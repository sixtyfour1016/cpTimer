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
const FULL_CROP:SourceCrop={x:0,y:0,width:1,height:1};
/** Map a detector box from original-frame coordinates into a selected source crop. */
export function mapBoxToCrop(box:NormalizedCubeBox|undefined,crop:SourceCrop):NormalizedCubeBox|undefined {
  if(!valid(box)||!validCrop(crop))return undefined;
  const left=Math.max(box.x,crop.x),top=Math.max(box.y,crop.y);
  const right=Math.min(box.x+box.w,crop.x+crop.width),bottom=Math.min(box.y+box.h,crop.y+crop.height);
  if(right<=left||bottom<=top)return undefined;
  return {x:(left-crop.x)/crop.width,y:(top-crop.y)/crop.height,
    w:(right-left)/crop.width,h:(bottom-top)/crop.height};
}
function validCrop(c:SourceCrop):boolean {
  return [c.x,c.y,c.width,c.height].every(Number.isFinite)&&c.x>=0&&c.y>=0&&c.width>0&&c.height>0&&c.x+c.width<=1.000001&&c.y+c.height<=1.000001;
}
/** Resolve manual crop first, then map/apply follow in that local coordinate space. */
export function frameSourceCrop(box:NormalizedCubeBox|undefined,manual:SourceCrop|undefined,follow:boolean,zoom:number,sourceAspect:number,outputAspect:number):SourceCrop|undefined {
  const outer=manual??FULL_CROP;
  if(!follow||!box)return manual;
  const localBox=mapBoxToCrop(box,outer);
  if(!localBox)return manual;
  const localAspect=sourceAspect*outer.width/outer.height;
  const inner=cropAtZoom(localBox,zoom,localAspect,outputAspect);
  return {x:outer.x+inner.x*outer.width,y:outer.y+inner.y*outer.height,
    width:inner.width*outer.width,height:inner.height*outer.height};
}
export function cropAtZoom(box:NormalizedCubeBox|undefined,zoom:number,sourceAspect=1,outputAspect=1):SourceCrop {
  const requested=Math.max(1,Math.min(2.8,Number.isFinite(zoom)?zoom:1));
  const source=Number.isFinite(sourceAspect)&&sourceAspect>0?sourceAspect:1;
  const output=Number.isFinite(outputAspect)&&outputAspect>0?outputAspect:1;
  // A source window must match the output aspect; otherwise drawImage stretches landscape footage.
  let baseWidth=output/source,baseHeight=1;
  if(baseWidth>1){baseHeight=1/baseWidth;baseWidth=1;}
  // Keep the subject between the header and lower panel; landscape also leaves
  // room for the right-hand move panel and the lower-left 3D-cube inset.
  const landscape=output>1.1;
  const safeLeft=landscape?.18:.04,safeRight=landscape?.57:.96;
  const safeTop=landscape?.26:.24,safeBottom=landscape?.74:.76;
  const safeHeight=safeBottom-safeTop,safeWidth=safeRight-safeLeft;
  const scale=box?Math.min(requested,Math.max(1,baseHeight*safeHeight/box.h),Math.max(1,baseWidth*safeWidth/box.w)):requested;
  const width=baseWidth/scale,height=baseHeight/scale;
  if(!box)return {x:0,y:0,width:1,height:1};
  const cx=box.x+box.w/2,cy=box.y+box.h/2;
  const lowY=safeTop+box.h*scale/(2*baseHeight),highY=safeBottom-box.h*scale/(2*baseHeight);
  const targetY=lowY<=highY?Math.max(lowY,Math.min(highY,.46)):.46;
  const lowX=safeLeft+box.w*scale/(2*baseWidth),highX=safeRight-box.w*scale/(2*baseWidth);
  const targetX=lowX<=highX?Math.max(lowX,Math.min(highX,landscape?.40:.5)):(safeLeft+safeRight)/2;
  return {x:Math.max(0,Math.min(1-width,cx-targetX*width)),y:Math.max(0,Math.min(1-height,cy-targetY*height)),width,height};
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
