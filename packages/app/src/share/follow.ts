import type { FrameObservation } from '@cube/contracts';
import type { CameraBoxSample } from '../data/db.js';
export interface NormalizedCubeBox { x:number; y:number; w:number; h:number }
const valid=(b:NormalizedCubeBox|undefined): b is NormalizedCubeBox => !!b && [b.x,b.y,b.w,b.h].every(Number.isFinite) && b.w>0 && b.h>0 && b.x>=0 && b.y>=0 && b.x+b.w<=1.001 && b.y+b.h<=1.001;
/** The local vision service provides a normalised `cubeBox` alongside its sticker observations. */
export function cameraBoxTrack(observations:readonly FrameObservation[]):CameraBoxSample[] {
  const boxes=observations.flatMap(o=>{
    const box=(o as FrameObservation&{cubeBox?:NormalizedCubeBox}).cubeBox;
    return o.cubeFound && Number.isFinite(o.tMs) && valid(box) ? [{tMs:o.tMs,box:{...box}}] : [];
  });
  return boxes.sort((a,b)=>a.tMs-b.tMs).filter((sample,i,all)=>i===0||sample.tMs>all[i-1]!.tMs);
}
/** Interpolates valid adjacent detector boxes; stale tracks drop back to a full-frame shot. */
export function boxAt(track:readonly CameraBoxSample[],tMs:number,maxGapMs=900):NormalizedCubeBox|undefined {
  if(!track.length||!Number.isFinite(tMs))return undefined;
  const hi=track.findIndex(s=>s.tMs>=tMs);
  if(hi===0)return track[0]!.tMs-tMs<=maxGapMs?track[0]!.box:undefined;
  if(hi<0){const last=track.at(-1)!;return tMs-last.tMs<=maxGapMs?last.box:undefined;}
  const a=track[hi-1]!,b=track[hi]!;
  if(b.tMs-a.tMs>maxGapMs)return (tMs-a.tMs<=maxGapMs?a.box:b.tMs-tMs<=maxGapMs?b.box:undefined);
  const f=Math.max(0,Math.min(1,(tMs-a.tMs)/(b.tMs-a.tMs)));
  return {x:a.box.x+(b.box.x-a.box.x)*f,y:a.box.y+(b.box.y-a.box.y)*f,w:a.box.w+(b.box.w-a.box.w)*f,h:a.box.h+(b.box.h-a.box.h)*f};
}
export interface SourceCrop { x:number; y:number; width:number; height:number }
export function cropAtZoom(box:NormalizedCubeBox|undefined,zoom:number,sourceAspect=1,outputAspect=1):SourceCrop {
  const requested=Math.max(1,Math.min(2.8,Number.isFinite(zoom)?zoom:1));
  const source=Number.isFinite(sourceAspect)&&sourceAspect>0?sourceAspect:1;
  const output=Number.isFinite(outputAspect)&&outputAspect>0?outputAspect:1;
  // A source window must match the output aspect; otherwise drawImage stretches landscape footage.
  let baseWidth=output/source,baseHeight=1;
  if(baseWidth>1){baseHeight=1/baseWidth;baseWidth=1;}
  // Header is above this band; the current/next panel and logo are below it.
  // Lower the effective zoom when needed to keep the detected cube inside the clear band.
  const safeTop=.14,safeBottom=.79,safeHeight=safeBottom-safeTop,safeWidth=.94;
  const scale=box?Math.min(requested,Math.max(1,baseHeight*safeHeight/box.h),Math.max(1,baseWidth*safeWidth/box.w)):requested;
  const width=baseWidth/scale,height=baseHeight/scale;
  if(!box)return {x:0,y:0,width:1,height:1};
  const cx=box.x+box.w/2,cy=box.y+box.h/2;
  const low=safeTop+box.h*scale/(2*baseHeight),high=safeBottom-box.h*scale/(2*baseHeight);
  const targetY=low<=high?Math.max(low,Math.min(high,.46)):.46;
  return {x:Math.max(0,Math.min(1-width,cx-width/2)),y:Math.max(0,Math.min(1-height,cy-targetY*height)),width,height};
}

/** Centered smoothing is deterministic during seeks/replay and does not invent a
 * target across a detection gap. Only used for compositing, never as evidence. */
export function smoothBoxAt(track:readonly CameraBoxSample[],timeMs:number):NormalizedCubeBox|undefined {
  const base=boxAt(track,timeMs,250);
  if(!base)return undefined;
  const sum={x:0,y:0,w:0,h:0};let weights=0;
  for(const [delta,w] of [[-90,1],[-45,2],[0,3],[45,2],[90,1]] as const) {
    const b=delta===0?base:boxAt(track,timeMs+delta,160);
    if(!b||Math.hypot(b.x-base.x,b.y-base.y)>.15)continue;
    weights+=w;sum.x+=w*b.x;sum.y+=w*b.y;sum.w+=w*b.w;sum.h+=w*b.h;
  }
  return {x:sum.x/weights,y:sum.y/weights,w:sum.w/weights,h:sum.h/weights};
}
