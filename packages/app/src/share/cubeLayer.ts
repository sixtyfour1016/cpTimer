import type { CubeScene } from '../cube3d/scene.js';
import { stateAt } from '../cube3d/state.js';
import { poseAt,viewForPose,viewPose,replayView } from '../cube3d/pov.js';
import { DEFAULT_VIEW,focusAt,focusViews } from '../cube3d/focus.js';
import { solvePovTrack } from '../camera/camera-pose-track.js';
import { splitAtPickup,pickupPrefixAlg } from '@cube/coach';
import type { SolveRow } from '../data/db.js';
import type { CubeAppearance } from '../cube/appearance.js';
import type { PreparedContent } from './content.js';
import { checkAbort,nextPaint } from './lifecycle.js';
/** Adapter for the frozen, RAF-based scene API. Copies within the same paint as WebGL rendering. */
export async function createCubeLayer(solve:SolveRow,appearance:CubeAppearance,prepared:PreparedContent,signal:AbortSignal) {
  const {createCubeScene}=await import('../cube3d/scene.js');
  checkAbort(signal);
  const {prefix,moves}=splitAtPickup(solve.reconstruction?.moves??[]);
  const scramble=`${solve.scramble} ${pickupPrefixAlg(prefix)}`.trim();
  const track=solvePovTrack(solve.cameraPoses??[],solve.cuberPov,solve.povTransform);
  const fallback=viewPose(DEFAULT_VIEW);
  const firstPose=solve.cuberPov??poseAt(track,0);
  const startView=firstPose?viewForPose(firstPose,stateAt(scramble,moves,0)):fallback;
  const focuses=focusViews(scramble,moves,prepared.analysis?.splits??[]);
  const root=document.createElement('div');
  root.style.cssText='position:fixed;left:-1000px;top:0;width:280px;height:280px;pointer-events:none';
  document.body.append(root);
  let lost=false;
  let scene:CubeScene;
  try {scene=createCubeScene(root,()=>{lost=true;},appearance);}catch(error){root.remove();throw error;}
  const image=new OffscreenCanvas(280,280),ctx=image.getContext('2d',{willReadFrequently:true})!;
  const source=root.querySelector('canvas')!;
  const draw=async(timeMs:number)=>{
    checkAbort(signal);if(lost)throw new Error('The cube WebGL context was lost. Retry export.');
    const state=stateAt(scramble,moves,timeMs),physical=poseAt(track,timeMs),focus=focusAt(focuses,timeMs);
    scene.setRotation(replayView('rough',physical?viewForPose(physical,state):undefined,startView,focus?viewPose(focus):undefined,(solve.cuberPov||solve.povTransform)?Math.max(0,Math.min(1,timeMs/400)):1));
    scene.update(state);
    // Scene queued its RAF first. Our continuation copies before the browser clears its drawing buffer.
    await nextPaint(signal);checkAbort(signal);ctx.clearRect(0,0,280,280);ctx.drawImage(source,0,0,280,280);return image;
  };
  let disposed=false;
  const dispose=()=>{if(disposed)return;disposed=true;scene.dispose();root.remove();image.width=1;image.height=1;};
  try {
    // The scene exposes no model-ready promise. Wait for actual non-shadow pixels, rather than a fixed delay.
    const deadline=performance.now()+15000;
    for(;;){
      await draw(0);
      const pixels=ctx.getImageData(60,60,160,160).data;
      let visible=0;for(let i=0;i<pixels.length;i+=4)if(pixels[i+3]!>200&&Math.max(pixels[i]!,pixels[i+1]!,pixels[i+2]!)>65)visible++;
      if(visible>600)break;
      if(performance.now()>deadline)throw new Error('The cube model did not become ready. Retry or disable the 3D cube.');
    }
    return {draw,dispose};
  }catch(error){dispose();throw error;}
}
