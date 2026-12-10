/**
 * Opt-in fast-footage mode. Infer the 24-way body orientation using fixed cube
 * centres and the continuous fitted pose. This is independent of the moves
 * and doesn't consume a reference solution or a solver's algorithm sheet.
 */
import { SOLVED_FACELETS, WCA_SCHEME, type FrameObservation } from '@cube/contracts';
import { applyMoves, ROTATIONS } from '@cube/engine';
import { CAM, type DecodeOutput } from './decode.js';
import { decodeRealVideo, type RealVideoOptions } from './realVideo.js';

type Q = [number, number, number, number];
type V = [number, number, number];
type Observed = FrameObservation & { poseRvec?: V; orientationTrack?: {idx:number;cost:number[]} };
const SIDES = ['up','right','front','down','left','back'];
const LETTER = {W:'U',R:'R',G:'F',Y:'D',O:'L',B:'B'} as const;
const NORMAL: Record<string,V> = {R:[1,0,0],U:[0,1,0],F:[0,0,1],L:[-1,0,0],D:[0,-1,0],B:[0,0,-1]};
const CENTRES = [4,13,22,31,40,49];
function mul(a:Q,b:Q):Q {
 const [x,y,z,w]=a,[u,v,t,s]=b;
 return [w*u+x*s+y*t-z*v,w*v-x*t+y*s+z*u,w*t+x*v-y*u+z*s,w*s-x*u-y*v-z*t];
}
function fromBasis(x:V,y:V,z:V):Q {
 const [a,d,g]=x,[b,e,h]=y,[c,f,i]=z;
 const trace=a+e+i;
 if(trace>0){const s=2*Math.sqrt(trace+1);return [(h-f)/s,(c-g)/s,(d-b)/s,s/4];}
 if(a>e && a>i){const s=2*Math.sqrt(1+a-e-i);return [s/4,(b+d)/s,(c+g)/s,(h-f)/s];}
 if(e>i){const s=2*Math.sqrt(1+e-a-i);return [(b+d)/s,s/4,(f+h)/s,(c-g)/s];}
 const s=2*Math.sqrt(1+i-a-e);return [(c+g)/s,(f+h)/s,s/4,(d-b)/s];
}
const GRIPS=ROTATIONS.map(({moves})=>{
 const f=applyMoves(SOLVED_FACELETS,moves);
 const axis=(c:string)=>NORMAL['URFDLB'[CENTRES.findIndex(j=>f[j]===c)]!]!;
 return fromBasis(axis('R'),axis('U'),axis('F'));
});
const FROM_CV:Q=[1,0,0,0], TO_BODY:Q=[Math.SQRT1_2,0,0,Math.SQRT1_2];
const degAngle=(a:Q,b:Q)=>2*Math.acos(Math.min(1,Math.abs(a[0]*b[0]+a[1]*b[1]+a[2]*b[2]+a[3]*b[3])))*180/Math.PI;
function validPose(v: V | undefined): v is V {
 return Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
}
function centreReads(o: Observed) {
 if (!o.cubeFound) return [];
 return o.sides.flatMap(f => {
  const k = SIDES.indexOf(f.side), s = f.stickers[4], view = (f as typeof f & {view?: number}).view;
  if (k < 0 || !s?.color || !(s.confidence > .58) || !LETTER[s.color]) return [];
  return [{j: CENTRES[k]!, letter: LETTER[s.color], w: s.confidence * Math.max(.18, Number.isFinite(view) ? view! : .6) * (o.midTurn ? .68 : 1)}];
 });
}
function cameraGrips(v:V|undefined):Q[]|null {
 if(!validPose(v))return null;
 const t=Math.hypot(...v),s=t>0?Math.sin(t/2)/t:0;
 const body=mul(mul(FROM_CV,[v[0]*s,v[1]*s,v[2]*s,Math.cos(t/2)]),TO_BODY);
 return GRIPS.map(g=>mul(body,g));
}
/** Weak pose evidence can be overridden by the sticker fit; no hard lock. */
export function withOrientationTrack(observations: readonly Observed[]):Observed[] {
 if(!observations.length || !observations.some(o=>o.cubeFound && validPose(o.poseRvec)))return observations.slice();
 const n=observations.length,r=CAM.length;
 const back:Uint8Array[]=[];const forwards:number[][]=[];const emissions:number[][]=[];const trans:Float32Array[]=[];
 let prev=Array<number>(r).fill(0),prevPose:Q[]|null=null;
 for(let t=0;t<n;t++){
  const o=observations[t]!,pose=o.cubeFound ? cameraGrips(o.poseRvec) : null,dt=t?Math.max(0,o.tMs-observations[t-1]!.tMs):33;
  const c=centreReads(o);
  const emis=CAM.map(perm=>c.reduce((a,{j,letter,w})=>a+(SOLVED_FACELETS[perm[j]!]===letter?4*w:-3*w),0));
  const rot=new Float32Array(r*r),p=new Uint8Array(r),next=[];
  for(let j=0;j<r;j++){
   let best=-Infinity,k0=0;
   for(let k=0;k<r;k++){
    let cost=0;
    if(!pose||!prevPose)cost=k===j?0:pose||prevPose?0.6:1.4;
    else {const angle=degAngle(pose[j]!,prevPose[k]!);cost=.04*Math.max(0,angle-dt*.52)+.09*Math.max(0,angle-dt*1.3-12);}
    rot[j*r+k]=cost;
    const a=prev[k]!-rot[j*r+k]!;
    if(a>best){best=a;k0=k;}
   }
   next.push(best+emis[j]!);p[j]=k0;
  }
  back.push(p);forwards.push(next);emissions.push(emis);trans.push(rot);
  prev=next;prevPose=pose;
 }
 let j=prev.indexOf(Math.max(...prev));
 const path:number[]=[];
 for(let t=n-1;t>=0;t--){path[t]=j;j=back[t]![j]!;}
 let after=Array<number>(r).fill(0);
 const out=observations.slice();
 for(let t=n-1;t>=0;t--){
  const p=forwards[t]!.map((x,k)=>x+after[k]!),m=Math.max(...p);
  out[t]={...observations[t]!,orientationTrack:{idx:path[t]!,cost:p.map(x=>Math.min(14,(m-x)*.68))}};
  const next=after,tr=trans[t]!,em=emissions[t]!;
  after=Array.from({length:r},(_,k)=>Math.max(...next.map((a,j)=>a+em[j]!-tr[j*r+k]!)));
 }
 return out;
}

/**
 * Experimental opt-in. Relax the turn gap and avoid guessing stock last-layer
 * algorithms. Skip pose guidance when the video has no usable orientation anchors.
 */
export function decodeFastVideo(observations: FrameObservation[], scramble: string, opts: RealVideoOptions = {}): DecodeOutput {
 const { startMs, stopMs } = opts;
 const frames: Observed[] = observations.filter(o => Number.isFinite(o.tMs)
  && (startMs === undefined || o.tMs >= startMs - 150)
  && (stopMs === undefined || o.tMs <= stopMs + 300));
 const fallback = () => decodeRealVideo(frames, scramble, opts);
 // A centre identifies a face, not a layer turn. Don't run speculative recovery
 // without non-centre reads at two distinct times in the same solve window.
 let firstStickerMs: number | undefined, enoughStickers = false;
 for (const o of frames) {
  if (!o.cubeFound || !o.sides.some(f => f.stickers.some((s, i) => i !== 4 && s.color && s.confidence > 0))) continue;
  if (firstStickerMs === undefined) firstStickerMs = o.tMs;
  else if (o.tMs !== firstStickerMs) { enoughStickers = true; break; }
 }
 if (!enoughStickers) return fallback();

 const wcaScheme = !opts.scheme || (Object.keys(WCA_SCHEME) as Array<keyof typeof WCA_SCHEME>)
  .every(face => opts.scheme?.[face] === WCA_SCHEME[face]);
 const poseTimes = new Set(frames.filter(o => o.cubeFound && validPose(o.poseRvec)).map(o => o.tMs));
 const canGuide = wcaScheme && opts.poseOrientations !== false && poseTimes.size >= 2 && frames.some(o => {
  if (o.midTurn || !validPose(o.poseRvec)) return false;
  const centres = centreReads(o);
  return new Set(centres.map(r => r.j)).size >= 2 && new Set(centres.map(r => r.letter)).size >= 2;
 });
 const fast = {...opts, minTurnGapMs: 20, motionWeight: .65, moveCost: 2.5, faceFloor: 3, reorientCost: 2, lastLayer: false};
 const primary = decodeRealVideo(canGuide ? withOrientationTrack(frames) : frames, scramble, {...fast, poseOrientations: canGuide});
 if (primary.solved) return {...primary, log: [...primary.log, canGuide ? 'fast footage: pose-guided raw turns' : 'fast footage: unassisted raw turns']};
 const raw = decodeRealVideo(frames, scramble, {...fast, moveCost: 1.5, poseOrientations: false});
 if (raw.solved) return {...raw, log: [...raw.log, 'fast footage: unassisted raw turns']};
 return {...primary, log: [...primary.log, 'both fast-footage passes failed to end solved']};
}
