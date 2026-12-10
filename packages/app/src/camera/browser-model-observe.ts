import { ALL_FORMATS, BlobSource, VideoSampleSink, Input } from 'mediabunny';
import type { FrameObservation } from '@cube/contracts';
import { ModelObservationTracker, MODEL_CROP_SIDE } from '../../../vision/src/model-observation.js';
import { readCubeBoxes, readPoseOutput, type Letterbox } from '../../../vision/src/model-tensors.js';

const DEVICE_MODELS = {
  'cube-bbox-640.onnx': 'eb8735b0c9b90b6eb2c8612681ad005bbdcc003b0f8c2a2f35d632e7eef17382',
  'cube-pose-256.onnx': '98f290d60302d1855a38297072f2220569c73da6647f1b0b6540470a44e3a60b',
} as const;
export const BROWSER_MODEL_FILES = Object.keys(DEVICE_MODELS);

async function modelBytes(file: File | undefined, name: keyof typeof DEVICE_MODELS) {
  if (!file) throw new Error(`Choose both local ONNX files; ${name} is missing.`);
  if (file.size > 100 * 1024 * 1024) throw new Error(`${name} is larger than expected.`);
  const data = await file.arrayBuffer();
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),x=>x.toString(16).padStart(2,'0')).join('');
  if(hash!==DEVICE_MODELS[name])throw new Error(`${name} does not match the supported model checkpoint.`);
  return new Uint8Array(data);
}

function letterbox(source:CanvasImageSource, left:number, top:number, width:number, height:number, target:OffscreenCanvas){
  const scale=Math.min(target.width/width,target.height/height);
  const w=Math.max(1,Math.round(width*scale)), h=Math.max(1,Math.round(height*scale));
  const x=Math.floor((target.width-w)/2), y=Math.floor((target.height-h)/2);
  const ctx=target.getContext('2d',{willReadFrequently:true})!;
  ctx.fillStyle='#727272';ctx.fillRect(0,0,target.width,target.height);
  ctx.drawImage(source,left,top,width,height,x,y,w,h);
  return {transform:{scale,x,y,width,height} satisfies Letterbox, pixels:ctx.getImageData(0,0,target.width,target.height).data};
}

export async function observeBrowserVideo(
  blob: Blob, files: readonly File[], startMs: number, stopMs: number, progress: (fraction:number)=>void,
): Promise<FrameObservation[]> {
  if (!(await navigator.gpu?.requestAdapter())) throw new Error('WebGPU is unavailable in this browser.');
  if (![startMs,stopMs].every(Number.isFinite) || startMs<0 || stopMs<=startMs) throw new Error('Invalid solve video time range.');
  const [boxBytes,poseBytes]=await Promise.all(Object.keys(DEVICE_MODELS).map(
    name=>modelBytes(files.find(file=>file.name===name),name as keyof typeof DEVICE_MODELS)));
  // Keep the JS loader paired with its matching WASM binaries. Bundling its
  // Emscripten worker through Vite changes how it resolves the runtime ABI.
  const runtimeRoot = new URL(import.meta.env.BASE_URL + 'vendor/ort/', location.origin).href;
  const runtimeEntry = runtimeRoot + 'ort.webgpu.bundle.min.mjs';
  const ort = await import(/* @vite-ignore */ runtimeEntry) as typeof import('onnxruntime-web/webgpu');
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = runtimeRoot;
  const box=await ort.InferenceSession.create(boxBytes!,{executionProviders:['webgpu']});
  const input=new Input({source:new BlobSource(blob),formats:ALL_FORMATS});
  try {
    const pose=await ort.InferenceSession.create(poseBytes!,{executionProviders:['webgpu']});
    try{
      const track=await input.getPrimaryVideoTrack();
      if(!track||!await track.canDecode())throw new Error('This browser cannot decode the recorded video.');
      const pts0=await track.getFirstTimestamp();
      const sink=new VideoSampleSink(track,{hardwareAcceleration:'prefer-software'});
      const tracker=new ModelObservationTracker(), result:FrameObservation[]=[];
      const [det,read,fit]=[640,256,MODEL_CROP_SIDE].map(edge=>new OffscreenCanvas(edge,edge)) as [OffscreenCanvas,OffscreenCanvas,OffscreenCanvas];
      const raw = new OffscreenCanvas(1,1);
      const display = new OffscreenCanvas(1,1);
      let previous: {rect: [number,number,number,number]; energy:number} | undefined;
      let previousPixels: Uint8ClampedArray | undefined;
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
      for await(const sample of sink.samples(pts0+startMs/1000,pts0+stopMs/1000+0.001)){
        const tMs=Math.max(0,(sample.timestamp-pts0)*1000),frame=result.length;
        let canvas: OffscreenCanvas;
        try {
          const {width, height} = sample.visibleRect;
          if (width < 16 || height < 16 || width * height > 3840 * 2160) throw new Error('Unsupported decoded video size.');
          if (raw.width !== width || raw.height !== height) { raw.width = width; raw.height = height; }
          const videoFrame = sample.toVideoFrame();
          try {
            const bytes = new Uint8ClampedArray(width * height * 4);
            await videoFrame.copyTo(bytes, {format:'RGBA', layout:[{offset:0,stride:width*4}]});
            raw.getContext('2d',{willReadFrequently:true})!.putImageData(new ImageData(bytes,width,height),0,0);
            if (frame === 0) console.info('Browser reconstruction: decoded pixel', Array.from(bytes.slice(bytes.length >>> 1,(bytes.length >>> 1)+12)));
          } finally { videoFrame.close(); }
          if (!sample.rotation && !sample.flip && width === sample.displayWidth && height === sample.displayHeight) {
            canvas = raw;
          } else {
            if (display.width !== sample.displayWidth || display.height !== sample.displayHeight) {
              display.width = sample.displayWidth; display.height = sample.displayHeight;
            }
            const ctx=display.getContext('2d',{willReadFrequently:true})!;
            ctx.resetTransform(); ctx.clearRect(0,0,display.width,display.height);
            ctx.translate(display.width/2,display.height/2);
            if(sample.flip) ctx.scale(-1,1);
            ctx.rotate(sample.rotation*Math.PI/180);
            ctx.drawImage(raw,-sample.squarePixelWidth/2,-sample.squarePixelHeight/2,sample.squarePixelWidth,sample.squarePixelHeight);
            canvas=display;
          }
        } finally { sample.close(); }
        const {width,height}=canvas;
        const d=letterbox(canvas,0,0,width,height,det);
        if(frame===0) console.info("Browser reconstruction: first frame", width, height, Array.from(d.pixels.slice((320*640+320)*4,(320*640+324)*4)));
        const boxes=await run(box,d.pixels,640,(data,dims)=>{ for(let i=4*dims[2]!;i<data.length;i++) peakBox=Math.max(peakBox,data[i]!); return readCubeBoxes(data,dims,d.transform); });
        // Rank all detections, not just the first box. A static spare often has
        // higher detector confidence than the turning cube.
        const dist=(r:number[],p:number[])=>Math.hypot((r[0]!+r[2]!)-(p[0]!+p[2]!),(r[1]!+r[3]!)-(p[1]!+p[3]!))/2;
        const before = previousPixels;
        const prior = previous;
        const ranked = boxes.map((box) => {
          const [l,t,r,b]=box.rect, w=r-l, h=b-t;
          const distance = prior ? dist(box.rect,prior.rect) : Infinity;
          const linked = distance < Math.max(w,h) * .7;
          let energy=0;
          if (before) {
            for (let y=1;y<=6;y++) for(let x=1;x<=6;x++) {
              const lx=Math.min(639,Math.max(0,Math.round((l+w*x/7)*d.transform.scale+d.transform.x)));
              const ly=Math.min(639,Math.max(0,Math.round((t+h*y/7)*d.transform.scale+d.transform.y)));
              const offset=4*(ly*640+lx);
              for(let c=0;c<3;c++) energy += Math.abs(d.pixels[offset+c]!-before[offset+c]!);
            }
            energy /= 36*3*255;
          }
          const smoothed=linked && prior ? .55*energy+.45*prior.energy : energy;
          return { ...box, linked, energy:smoothed, value:box.score+Math.min(.85,4*smoothed)+(linked ? .04 : 0) };
        });
        previousPixels=d.pixels;
        const chosen=ranked.sort((a,b)=>b.value-a.value)[0];
        if(!chosen){result.push(tracker.process({frame,tMs,box:null,points:[]}).observation);continue;}
        detected++;
        if (prior && !chosen.linked) tracker.reset();
        previous=chosen;
        const [l,t,r,b]=chosen.rect,dx=Math.round((r-l)*.26),dy=Math.round((b-t)*.26);
        const x=Math.max(0,l-dx),y=Math.max(0,t-dy),cw=Math.min(width,r+dx)-x,ch=Math.min(height,b+dy)-y;
        const z=letterbox(canvas,x,y,cw,ch,read);
        const q=letterbox(canvas,x,y,cw,ch,fit);
        const {points,landmarks}=await run(pose,z.pixels,256,(data,dims)=>{ for(let i=4*dims[2]!;i<13*dims[2]!;i++) peakPose=Math.max(peakPose,data[i]!); return readPoseOutput(data,dims,z.transform); });
        pointCount += points.length;
        landmarkCount += landmarks.length;
        const position=<T extends {x:number;y:number}>(p:T):T=>({...p,x:p.x*q.transform.scale+q.transform.x,y:p.y*q.transform.scale+q.transform.y});
        const {observation}=tracker.process({ frame,tMs,box:chosen.rect,points:points.map(position),landmarks:landmarks.map(position),rgba:q.pixels,
          cropTransform:[x,y,q.transform.scale,q.transform.x,q.transform.y] });
        const cameraObservation = {...observation,cubeBox:{x:l/width,y:t/height,w:(r-l)/width,h:(b-t)/height}};
        result.push(cameraObservation);
        progress(Math.min(1,Math.max(0,(tMs-startMs)/(stopMs-startMs))));
      }
      console.info('Browser reconstruction: model reads', {detected, pointCount, landmarkCount, peakBox, peakPose});
      if(!result.length)throw new Error('No decodable frames in the solve window.');
      return result;
    }finally{await pose.release();}
  }finally{input.dispose();await box.release();}
}
