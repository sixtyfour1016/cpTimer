import { Input,ALL_FORMATS,BlobSource,CanvasSink,AudioSampleSink,AudioSampleSource,AudioSample,canEncodeAudio,Output,Mp4OutputFormat,BufferTarget,CanvasSource } from 'mediabunny';
import type { SolveRow,VideoRow } from '../data/db.js';
import { exportFrameSize } from './layout.js';
import { chooseCodec,type ExportCodec } from './codec.js';
import { buildTimeline,pickupVideoMs,frameAt,videoToTimer } from './clock.js';
import { prepareContent,contentAt,liveRowsAt } from './content.js';
import { loadRankArt } from './rankArt.js';
import { drawFrame } from './draw.js';
import { loadExportFonts,type VideoTheme } from './videoTheme.js';
import type { ShortsMetadata,VideoExportOptions } from './options.js';
import { abortable,checkAbort } from './lifecycle.js';
import { createCubeLayer } from './cubeLayer.js';
import { boxAt,frameSourceCrop,smoothBoxAt } from './follow.js';
import type { SolveGrade } from '../components/solve-grade.js';
import { audioSampleWindow } from './audio.js';
import { renderShortsCues,type ShortsAudioCues } from './shortsAudio.js';
export async function inspectVideo(video:VideoRow,signal:AbortSignal,format:VideoExportOptions['format']='standard') {
  const input=new Input({source:new BlobSource(video.blob),formats:ALL_FORMATS});
  try{
    const track=await abortable(input.getPrimaryVideoTrack(),signal);
    if(!track || !await abortable(track.canDecode(),signal))throw new Error('Mediabunny cannot decode this recording in this browser.');
    const stats=await abortable(track.computePacketStats(120),signal);
    const sourceWidth=track.displayWidth,sourceHeight=track.displayHeight;
    const size=exportFrameSize(sourceWidth,sourceHeight,format);
    const fps=stats.averagePacketRate>=50?60:30;
    const codec=await abortable(chooseCodec(size.width,size.height,fps),signal);
    const audio=await abortable(input.getPrimaryAudioTrack(),signal);
    return {...size,sourceWidth,sourceHeight,fps,codec,hasAudio:!!audio};
  }finally{input.dispose();}
}
export async function loadLogo(signal:AbortSignal):Promise<HTMLImageElement> {
  const image=new Image();image.src='/icon.svg';
  await abortable(image.decode(),signal);return image;
}
export interface RenderRequest {
  solve:SolveRow;video:VideoRow;theme:VideoTheme;options:VideoExportOptions;showAnyway:boolean;
  grade?:SolveGrade;shortsMetadata?:ShortsMetadata;rankArtwork?:Blob;replacementAudio?:Blob;soundCues?:ShortsAudioCues;
  signal:AbortSignal;onProgress:(fraction:number)=>void;onCodec?:(codec:ExportCodec)=>void;
}
export async function renderVideo(r:RenderRequest) {
  const started=performance.now();checkAbort(r.signal);
  const shorts=r.options.format==='shorts';
  const info=await inspectVideo(r.video,r.signal,r.options.format);r.onCodec?.(info.codec);checkAbort(r.signal);
  await abortable(loadExportFonts(r.theme),r.signal);
  const logo=r.options.logo?await loadLogo(r.signal):undefined;
  const rankArt=r.options.endCard?await loadRankArt(shorts?(r.options.showcaseRank?'S':undefined):r.grade?.tier,r.signal,shorts?r.rankArtwork:undefined):undefined;
  const prepared=prepareContent(r.solve);
  const timeline=buildTimeline(r.video.markers,r.options,info.fps,pickupVideoMs(r.solve));
  const canvas=new OffscreenCanvas(info.width,info.height),ctx=canvas.getContext('2d')!;
  const frozen=new OffscreenCanvas(info.sourceWidth,info.sourceHeight),frozenCtx=frozen.getContext('2d')!;
  const target=new BufferTarget();
  const output=new Output({format:new Mp4OutputFormat({fastStart:'in-memory'}),target});
  const source=new CanvasSource(canvas,{codec:info.codec.codec,fullCodecString:info.codec.fullCodecString,bitrate:8_000_000,latencyMode:'quality'});
  output.addVideoTrack(source,{frameRate:info.fps});
  let audioTrack:Awaited<ReturnType<Input['getPrimaryAudioTrack']>>=null;
  let audioSource:AudioSampleSource|undefined;
  let audioCodec:'aac'|'opus'|undefined;
  const input=new Input({source:new BlobSource(r.video.blob),formats:ALL_FORMATS});
  const dubbedInput=shorts&&r.replacementAudio?new Input({source:new BlobSource(r.replacementAudio),formats:ALL_FORMATS}):undefined;
  let iterator:ReturnType<CanvasSink['canvasesAtTimestamps']>|undefined;
  let audioIterator:ReturnType<AudioSampleSink['samples']>|undefined;
  let cube:Awaited<ReturnType<typeof createCubeLayer>>|undefined;
  const cancel=()=>{input.dispose();dubbedInput?.dispose();void output.cancel().catch(()=>{});};
  r.signal.addEventListener('abort',cancel,{once:true});
  try{
    checkAbort(r.signal);
    if(r.options.cube&&contentAt(prepared,0,r.showAnyway).showMoves)cube=await createCubeLayer(r.solve,shorts?{...r.theme.cube,model:'classic'}:r.theme.cube,prepared,r.signal);
    const track=await abortable(input.getPrimaryVideoTrack(),r.signal);
    if(!track)throw new Error('Recording has no video track.');
    const first=await abortable(track.getFirstTimestamp(),r.signal);
    if(r.options.audio||dubbedInput){
      audioTrack=await abortable((dubbedInput??input).getPrimaryAudioTrack(),r.signal);
      if(dubbedInput&&!audioTrack)throw new Error('The local replacement file has no audio track.');
      if(audioTrack&&!await abortable(audioTrack.canDecode(),r.signal))throw new Error(dubbedInput?'This browser cannot decode the local replacement audio.':'This browser cannot decode the recording audio. Turn off “Include recorded audio” to export silently.');
    }
    const cues=shorts&&!dubbedInput&&r.soundCues&&prepared.reliability==='solved'
      ?await renderShortsCues(timeline,r.video.markers,prepared.moves,r.soundCues,Boolean(audioTrack),r.signal)
      :undefined;
    if(audioTrack||cues){
      audioCodec=await abortable(canEncodeAudio('aac',{numberOfChannels:2,sampleRate:48000,bitrate:128_000}),r.signal)?'aac':
        await abortable(canEncodeAudio('opus',{numberOfChannels:2,sampleRate:48000,bitrate:128_000}),r.signal)?'opus':undefined;
      if(!audioCodec)throw new Error('This browser cannot encode AAC or Opus audio.');
      audioSource=new AudioSampleSource({codec:audioCodec,bitrate:128_000,transform:{numberOfChannels:2,sampleRate:48_000}});
      output.addAudioTrack(audioSource);
    }
    const sink=new CanvasSink(track,{width:info.sourceWidth,height:info.sourceHeight,fit:'contain',poolSize:2});
    function* timestamps(start:number,end:number){for(let i=start;i<end;i++)yield first+frameAt(timeline,i).videoMs/1000;}
    iterator=sink.canvasesAtTimestamps(timestamps(0,timeline.normalFrames));
    await abortable(output.start(),r.signal);
    for(let i=0;i<timeline.totalFrames;i++){
      checkAbort(r.signal);const at=frameAt(timeline,i);
      if(!at.endCard){
        // Reopen the sequential decoder at the replay boundary. This keeps at
        // most the sink's bounded frame pool, rather than storing the whole solve.
        if(at.replay&&i===timeline.normalFrames){
          await iterator.return(undefined);
          checkAbort(r.signal);
          iterator=sink.canvasesAtTimestamps(timestamps(i,timeline.clipFrames));
        }
        const frame=await abortable(iterator.next(),r.signal);
        if(frame.done||!frame.value)throw new Error(`Mediabunny could not read recording frame at ${(at.videoMs/1000).toFixed(2)} s.`);
        frozenCtx.drawImage(frame.value.canvas,0,0,info.sourceWidth,info.sourceHeight);
      }
      const timerMs=videoToTimer(at.videoMs,r.video.markers);
      const physicalCubeBox=(shorts?smoothBoxAt:boxAt)(r.solve.cameraTrack??[],at.videoMs);
      const box=r.options.followCube?physicalCubeBox:undefined;
      const sourceCrop=frameSourceCrop(box,r.options.sourceCrop.enabled?r.options.sourceCrop:undefined,
        r.options.followCube,r.options.followZoom,info.sourceWidth/info.sourceHeight,info.width/info.height);
      const cubeImage=cube&&!at.endCard?await cube.draw(timerMs):undefined;
      drawFrame(ctx,{source:frozen,sourceWidth:info.sourceWidth,sourceHeight:info.sourceHeight,size:info,sourceCrop,physicalCubeBox,prepared,content:(shorts?contentAt:liveRowsAt)(prepared,timerMs,r.showAnyway,r.theme.cube.palette),theme:r.theme,options:r.options,endCard:at.endCard,cube:cubeImage,logo,grade:r.grade,rankArt,replay:at.replay,shortsMetadata:r.shortsMetadata});
      await abortable(source.add(i/info.fps,1/info.fps),r.signal);
      r.onProgress((i+1)/timeline.totalFrames*.99);
      if(i%8===0)await abortable(new Promise<void>(resolve=>setTimeout(resolve,0)),r.signal);
    }
    source.close();
    if(audioTrack&&audioSource){
      // A replacement is mixed to the dialogue's output clock, including replay.
      // Original footage is left at its actual pitch and used only on the real-time pass.
      const audioStart=dubbedInput?await abortable(audioTrack.getFirstTimestamp(),r.signal):first+timeline.startMs/1000;
      const audioEnd=dubbedInput?audioStart+timeline.totalFrames/timeline.fps:first+timeline.endMs/1000;
      audioIterator=new AudioSampleSink(audioTrack).samples(audioStart,audioEnd);
      for await(const sample of audioIterator){
        checkAbort(r.signal);if(!sample)continue;
        let trimmed:AudioSample|undefined,encoded:AudioSample|undefined;
        try{
          const window=audioSampleWindow(sample.timestamp,sample.duration,audioStart,audioEnd,sample.sampleRate);
          if(!window)continue;
          const trimmedSample=sample.trim(window.startFrame,Math.min(sample.numberOfFrames,window.endFrame));trimmed=trimmedSample;
          const data=new Float32Array(trimmedSample.numberOfFrames*trimmedSample.numberOfChannels);
          trimmedSample.copyTo(data,{planeIndex:0,format:'f32'});
          encoded=new AudioSample({data,format:'f32',numberOfChannels:trimmedSample.numberOfChannels,sampleRate:trimmedSample.sampleRate,timestamp:window.timestamp});
          await abortable(audioSource.add(encoded),r.signal);
        }finally{
          sample.close();if(trimmed&&trimmed!==sample)trimmed.close();encoded?.close();
        }
      }
    }
    if(audioSource&&cues)for(const sample of AudioSample.fromAudioBuffer(cues.pcm,cues.start)){
      try{await abortable(audioSource.add(sample),r.signal);}finally{sample.close();}
    }
    audioSource?.close();
    await abortable(output.finalize(),r.signal);checkAbort(r.signal);
    if(!target.buffer)throw new Error('Encoder produced no MP4.');
    r.onProgress(1);
    return {blob:new Blob([target.buffer],{type:'video/mp4'}),codec:info.codec,width:info.width,height:info.height,fps:info.fps,duration:timeline.totalFrames/info.fps,audioIncluded:Boolean(audioSource),audioCodec,renderSeconds:(performance.now()-started)/1000};
  }finally{
    r.signal.removeEventListener('abort',cancel);
    input.dispose();dubbedInput?.dispose();
    try{await iterator?.return();}catch{/* disposed decoder */}
    try{await audioIterator?.return();}catch{/* disposed decoder */}
    if(output.state!=='finalized'&&output.state!=='canceled')await output.cancel().catch(()=>{});
    source.close();audioSource?.close();cube?.dispose();canvas.width=1;frozen.width=1;
  }
}
export type RenderedVideo=Awaited<ReturnType<typeof renderVideo>>;
