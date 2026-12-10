import { ALL_FORMATS, BlobSource, VideoSampleSink, Input } from 'mediabunny';
import type { FrameObservation } from '@cube/contracts';
import { ModelObservationTracker, MODEL_CROP_SIDE } from '../../../vision/src/model-observation.js';
import { readCubeBoxes, readPoseOutput } from '../../../vision/src/model-tensors.js';
import { letterboxRgba, paddedCropLetterboxRgba } from '../../../vision/src/model-image.js';
import { MovingTarget } from '../../../vision/src/model-target.js';
import { downloadStockModels } from './model-download.js';
import { BrowserModelFrameReader } from './browser-model-frame-reader.js';

export async function loadBrowserModelSessions(
  progress: (name: string, fraction: number, attempt: number, source: 'network' | 'cache') => void,
) {
  if (!(await navigator.gpu?.requestAdapter())) throw new Error('WebGPU is unavailable in this browser.');
  const [boxBytes,poseBytes]=await downloadStockModels(progress);
  // Keep the JS loader paired with its matching WASM binaries. Bundling its
  // Emscripten worker through Vite changes how it resolves the runtime ABI.
  const runtimeRoot = new URL(import.meta.env.BASE_URL + 'vendor/ort/', location.origin).href;
  const runtimeEntry = runtimeRoot + 'ort.webgpu.bundle.min.mjs';
  const ort = await import(/* @vite-ignore */ runtimeEntry) as typeof import('onnxruntime-web/webgpu');
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = runtimeRoot;
  const box=await ort.InferenceSession.create(boxBytes!,{executionProviders:['webgpu']});
  try {
    const pose=await ort.InferenceSession.create(poseBytes!,{executionProviders:['webgpu']});
    return {ort,box,pose,release:async()=>{try{await pose.release();}finally{await box.release();}}};
  } catch(error) {
    await box.release();
    throw error;
  }
}

export async function observeBrowserVideo(
  blob: Blob, startMs: number, stopMs: number,
  progress: (modelName: string, fraction: number, attempt: number, source: 'network' | 'cache') => void,
  videoProgress: (fraction: number) => void,
): Promise<FrameObservation[]> {
  if (![startMs,stopMs].every(Number.isFinite) || startMs<0 || stopMs<=startMs) throw new Error('Invalid solve video time range.');
  const models=await loadBrowserModelSessions(progress);
  const {ort,box,pose}=models;
  let input: Input | undefined;
  try {
    input=new Input({source:new BlobSource(blob),formats:ALL_FORMATS});
    try{
      const track=await input.getPrimaryVideoTrack();
      if(!track||!await track.canDecode())throw new Error('This browser cannot decode the recorded video.');
      const pts0=await track.getFirstTimestamp();
      const sink=new VideoSampleSink(track,{hardwareAcceleration:'prefer-software'});
      const tracker=new ModelObservationTracker(), selector=new MovingTarget(), result:FrameObservation[]=[];
      const det=new OffscreenCanvas(640,640);
      const frameReader = new BrowserModelFrameReader();
      let frame=0;
      let detected = 0, pointCount = 0, landmarkCount = 0, peakBox = 0, peakPose = 0;
      async function run<T>(model:typeof pose, pixels:Uint8ClampedArray, edge:number, decode:(data:Float32Array,dims:readonly number[])=>T){
        const size=edge*edge, channels=new Float32Array(3*size);
        for(let i=0;i<size;i++)for(let k=0;k<3;k++)channels[k*size+i]=pixels[4*i+k]!/255;
        const tensor=new ort.Tensor('float32',channels,[1,3,edge,edge]);
        try{
          const outputs=await model.run({[model.inputNames[0]!]:tensor});
          try{
            const output=outputs[model.outputNames[0]!];
            if(!(output?.data instanceof Float32Array))throw new Error('Unexpected ONNX output type.');
            return decode(output.data,output.dims);
          } finally { for(const output of Object.values(outputs))output.dispose(); }
        } finally { tensor.dispose(); }
      }
      for await(const sample of sink.samples(pts0)){
        const tMs=Math.max(0,(sample.timestamp-pts0)*1000),frameIndex=frame++;
        let image: {width:number;height:number;data:Uint8ClampedArray};
        try {
          image = await frameReader.read(sample);
          if (frameIndex === 0) console.info('Browser reconstruction: decoded pixel', Array.from(image.data.slice(image.data.length >>> 1,(image.data.length >>> 1)+12)));
        } finally { sample.close(); }
        const {width,height}=image;
        const d=letterboxRgba(image,det.width);
        if(frameIndex===0) console.info("Browser reconstruction: first frame", width, height, Array.from(d.pixels.slice((320*640+320)*4,(320*640+324)*4)));
        const boxes=await run(box,d.pixels,640,(data,dims)=>{ for(let i=4*dims[2]!;i<data.length;i++) peakBox=Math.max(peakBox,data[i]!); return readCubeBoxes(data,dims,d.transform); });
        const chosen=selector.choose(image.data,width,height,boxes.map(({rect,score})=>({box:rect,score})));
        if(!chosen){const observation=tracker.process({frame:frameIndex,tMs,box:null,points:[]}).observation;if(tMs>=startMs&&tMs<=stopMs)result.push(observation);continue;}
        detected++;
        const [l,t,r,b]=chosen;
        const z=paddedCropLetterboxRgba(image,chosen,256);
        const q=paddedCropLetterboxRgba(image,chosen,MODEL_CROP_SIDE);
        const {points,landmarks}=await run(pose,z.pixels,256,(data,dims)=>{ for(let i=4*dims[2]!;i<13*dims[2]!;i++) peakPose=Math.max(peakPose,data[i]!); return readPoseOutput(data,dims,z.transform); });
        pointCount += points.length;
        landmarkCount += landmarks.length;
        const position=<T extends {x:number;y:number}>(p:T):T=>({...p,x:p.x*q.transform.scale+q.transform.x,y:p.y*q.transform.scale+q.transform.y});
        const {observation}=tracker.process({frame:frameIndex,tMs,box:chosen,points:points.map(position),landmarks:landmarks.map(position),rgba:q.pixels,
          cropTransform:[...q.origin,q.transform.scale,q.transform.x,q.transform.y]});
        const cameraObservation = {...observation,cubeBox:{x:l/width,y:t/height,w:(r-l)/width,h:(b-t)/height}};
        if(tMs>=startMs&&tMs<=stopMs){result.push(cameraObservation);videoProgress(Math.min(1,Math.max(0,(tMs-startMs)/(stopMs-startMs))));}
      }
      console.info('Browser reconstruction: model reads', {detected, pointCount, landmarkCount, peakBox, peakPose});
      if(!result.length)throw new Error('No decodable frames in the solve window.');
      return result;
    }finally{input?.dispose();}
  }finally{await models.release();}
}
