import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import type { FrameObservation } from '@cube/contracts';
import { observeDetailed } from './observe.js';
import { defaultCalibration } from './colour.js';
import type { StickerPoint } from './weighted-stickers.js';
import type { GridLandmark } from './landmark-grid.js';
import { articulateObservation, cameraResidual, fitArticulated, projectWireframe, rotationVector, type ArticulatedPose, type CropTransform, type PosePrior, type ProjectedSticker } from './articulated-fit.js';

const side = 288;
const adapter = fileURLToPath(new URL('../model-runtime/model_frames.py', import.meta.url));
export interface ModelPacket {
  frame: number; tMs: number; box: null | [number, number, number, number];
  points: StickerPoint[]; landmarks?: GridLandmark[]; rgba?: string; cropTransform?: CropTransform;
}
export interface ModelFrame { observation: FrameObservation; modelPoints: number; targetFound: boolean;
  geometry?: { fit: ArticulatedPose; stickers: ProjectedSticker[]; crop: CropTransform } }

export class ModelObservationTracker {
  private prior?: PosePrior;
  reset(){this.prior=undefined;}
  process(p:ModelPacket):ModelFrame {
    if(!p.box){this.reset();return{observation:{frame:p.frame,tMs:p.tMs,cubeFound:false,sides:[]},modelPoints:0,targetFound:false};}
    const bytes=Buffer.from(p.rgba??'','base64');if(bytes.length!==side*side*4)throw new Error('Invalid model crop size');
    const transform=p.cropTransform;if(!transform||transform.length!==5||!transform.every(Number.isFinite)||transform[2]<=0)throw new Error('Invalid pose crop transform');
    const frame={width:side,height:side,data:Uint8ClampedArray.from(bytes)};
    const fit=fitArticulated(frame,p.landmarks??[],p.points,{frame:p.frame,transform,...(this.prior?{prior:this.prior}:{})});
    if(!fit)return{observation:{frame:p.frame,tMs:p.tMs,cubeFound:false,sides:[]},modelPoints:p.points.length,targetFound:true};
    this.prior={pose:fit.pose,frame:p.frame,transform};const stickers=projectWireframe(fit.pose,side,side);
    const residual=cameraResidual(fit.pose.R);
    const rvec=rotationVector(residual);
    const xs=stickers.flatMap(s=>s.visible?s.quad.map(p=>p[0]):[]),ys=stickers.flatMap(s=>s.visible?s.quad.map(p=>p[1]):[]);
    const cameraBox=xs.length&&ys.length?{x:Math.min(...xs)/side,y:Math.min(...ys)/side,w:(Math.max(...xs)-Math.min(...xs))/side,h:(Math.max(...ys)-Math.min(...ys))/side}:undefined;
    const observation=articulateObservation(fit,p.points,side,side,p.frame,p.tMs,stickers) as FrameObservation & {poseRvec:number[];cubeBox?:typeof cameraBox};
    observation.poseRvec=rvec;if(cameraBox)observation.cubeBox=cameraBox;
    return{observation,modelPoints:p.points.length,targetFound:true,geometry:{fit,stickers,crop:transform}};
  }
}

export async function* observeModelVideo(video: string, models: string, python = 'python3', articulated = false, window?:{startMs:number;stopMs:number}): AsyncGenerator<ModelFrame> {
  const child = spawn(python, ['-B', '-E', '-s', adapter, video, models,...(window?['--start-ms',String(window.startMs),'--stop-ms',String(window.stopMs)]:[])], { stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = '';
  child.stderr.setEncoding('utf8').on('data', (text: string) => { stderr = (stderr + text).slice(-2000); });
  const closed = once(child, 'close');
  // Attach a handler here, not only after reading stdout, to cover an invalid spawn.
  void closed.catch(() => undefined);
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
  const calibration = defaultCalibration();const articulatedTracker=new ModelObservationTracker();
  let lastTime = -1, lastFrame=-1, index = 0;
  try {
    for await (const line of lines) {
      const p: ModelPacket = JSON.parse(line);
      if ((index>0&&p.frame!==lastFrame+1) || !Number.isInteger(p.frame) || p.frame<0 || !Number.isFinite(p.tMs) || p.tMs < lastTime || !Array.isArray(p.points)) {
        throw new Error('Invalid model frame packet');
      }
      lastFrame=p.frame;index++;
      lastTime = p.tMs;
      if (!p.box) {
        articulatedTracker.reset();
        yield { observation: { frame: p.frame, tMs: p.tMs, cubeFound: false, sides: [] }, modelPoints: 0, targetFound: false };
        continue;
      }
      const bytes = Buffer.from(p.rgba ?? '', 'base64');
      if (bytes.length !== side * side * 4) throw new Error('Invalid model crop size');
      const frame = { width: side, height: side, data: Uint8ClampedArray.from(bytes) };
      if (articulated) {
        yield articulatedTracker.process(p);
        continue;
      }
      const { obs } = observeDetailed(frame, p.tMs, p.frame, calibration, { minGapBorder: .15, stickerPoints: p.points, ...(p.landmarks ? { landmarks: p.landmarks } : {}) });
      // The fitter bounds refer to the adapter's crop, not to the source video.
      delete obs.bbox;
      yield { observation: obs, modelPoints: p.points.length, targetFound: true };
    }
    const [code] = await closed;
    if (code !== 0 || !index) throw new Error(stderr || `Model worker exited with ${code}`);
  } finally {
    lines.close();
    if (child.exitCode === null && child.signalCode === null) child.kill();
  }
}
