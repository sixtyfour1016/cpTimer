import { useEffect,useMemo,useRef,useState } from 'react';
import type { SolveRow,VideoRow } from '../data/db.js';
import type { VideoTheme } from './videoTheme.js';
import { loadExportFonts } from './videoTheme.js';
import { SHORTS_REPLAY_SPEED,type ShortsMetadata,type VideoExportOptions } from './options.js';
import { prepareContent,contentAt,liveRowsAt } from './content.js';
import { drawFrame } from './draw.js';
import { buildTimeline,pickupVideoMs,videoToTimer } from './clock.js';
import { exportFrameSize } from './layout.js';
import { createCubeLayer } from './cubeLayer.js';
import { loadRankArt } from './rankArt.js';
import { loadLogo } from './render.js';
import { checkAbort } from './lifecycle.js';
import type { SolveGrade } from '../components/solve-grade.js';
import { boxAt,frameSourceCrop,smoothBoxAt } from './follow.js';
export function ExportPreview({solve,video,grade,theme,options,showAnyway,shortsMetadata,rankArtwork,onError}:{solve:SolveRow;video:VideoRow;grade?:SolveGrade;theme:VideoTheme;options:VideoExportOptions;showAnyway:boolean;shortsMetadata?:ShortsMetadata;rankArtwork?:Blob;onError:(s:string)=>void}) {
  const canvas=useRef<HTMLCanvasElement>(null),element=useRef<HTMLVideoElement>(null);
  const [url,setUrl]=useState(''),[playing,setPlaying]=useState(false),[time,setTime]=useState(0),[card,setCard]=useState(false);
  const shorts=options.format==='shorts',phase=useRef<'normal'|'replay'>('normal');
  const gradeTier=shorts?(options.showcaseRank?'S':undefined):grade?.tier;
  const prepared=useMemo(()=>prepareContent(solve),[solve]);
  const timeline=useMemo(()=>buildTimeline(video.markers,options,30,pickupVideoMs(solve)),[video,options,solve]);
  const latest=useRef({options,showAnyway,card,grade,shortsMetadata});latest.current={options,showAnyway,card,grade,shortsMetadata};
  useEffect(()=>{const u=URL.createObjectURL(video.blob);setUrl(u);return()=>URL.revokeObjectURL(u);},[video]);
  useEffect(()=>{
    const el=element.current;if(!el)return;
    el.pause();phase.current='normal';el.playbackRate=1;setPlaying(false);setCard(false);el.currentTime=timeline.startMs/1000;setTime(timeline.startMs);
  },[timeline.startMs,timeline.replayFrames,url]);
  useEffect(()=>{
    const controller=new AbortController();let raf=0,dead=false,busy=false,lastDraw='';
    let cube:Awaited<ReturnType<typeof createCubeLayer>>|undefined;
    let logo:HTMLImageElement|undefined;
    const raw=new OffscreenCanvas(1,1);const rawCtx=raw.getContext('2d')!;
    const setup=async()=>{
      await loadExportFonts(theme);checkAbort(controller.signal);
      const rankArt=await loadRankArt(gradeTier,controller.signal,shorts?rankArtwork:undefined);
      if(options.logo)logo=await loadLogo(controller.signal);
      if(options.cube&&contentAt(prepared,0,showAnyway).showMoves)cube=await createCubeLayer(solve,shorts?{...theme.cube,model:'classic'}:theme.cube,prepared,controller.signal);
      checkAbort(controller.signal);
      const tick=()=>{
        if(dead)return;raf=requestAnimationFrame(tick);
        const el=element.current,out=canvas.current;
        if(!el||!out||el.readyState<2||el.seeking||busy)return;
        const values=latest.current;
        const key=JSON.stringify([el.currentTime,el.ended,values.options,values.showAnyway,values.card,values.grade,values.shortsMetadata,phase.current]);
        if(key===lastDraw)return;
        busy=true;lastDraw=key;
        const draw=async()=>{
          const size=exportFrameSize(el.videoWidth,el.videoHeight,latest.current.options.format);
          if(out.width!==size.width||out.height!==size.height){out.width=size.width;out.height=size.height;}
          if(raw.width!==el.videoWidth||raw.height!==el.videoHeight){raw.width=el.videoWidth;raw.height=el.videoHeight;}
          // Capture BEFORE overlays. Never blur the previous preview's panels or text.
          rawCtx.drawImage(el,0,0);
          const t=el.currentTime*1000;
          const opts=latest.current;
          const replay=phase.current==='replay';
          if(!el.paused||el.ended){
            setTime(t);
            const end=replay?timeline.replayEndMs:timeline.endMs;
            if(t>=end-1000/30||el.ended){
              if(!replay&&timeline.replayFrames){
                phase.current='replay';el.currentTime=timeline.replayStartMs/1000;el.playbackRate=SHORTS_REPLAY_SPEED;
                void el.play().catch(error=>{setPlaying(false);onError(String(error));});return;
              }
              el.pause();setPlaying(false);setCard(opts.options.endCard);
            }
          }
          const timerMs=videoToTimer(t,video.markers);
          const cubeImage=cube&&!opts.card?await cube.draw(timerMs):undefined;
          if(dead)return;
          const physicalCubeBox=(shorts?smoothBoxAt:boxAt)(solve.cameraTrack??[],t);
          const box=opts.options.followCube?physicalCubeBox:undefined;
          const sourceCrop=frameSourceCrop(box,opts.options.sourceCrop.enabled?opts.options.sourceCrop:undefined,
            opts.options.followCube,opts.options.followZoom,el.videoWidth/el.videoHeight,size.width/size.height);
          drawFrame(out.getContext('2d')!,{source:raw,sourceWidth:raw.width,sourceHeight:raw.height,size,sourceCrop,physicalCubeBox,prepared,content:(shorts?contentAt:liveRowsAt)(prepared,timerMs,opts.showAnyway,theme.cube.palette),theme,options:opts.options,endCard:opts.card,cube:cubeImage,logo,grade:opts.grade,rankArt,replay,shortsMetadata:opts.shortsMetadata});
        };
        void draw().catch(error=>{if(!dead){dead=true;cancelAnimationFrame(raf);cube?.dispose();onError(error instanceof Error?error.message:String(error));}}).finally(()=>{busy=false;});
      };tick();
    };
    void setup().catch(error=>{if(!controller.signal.aborted)onError(error instanceof Error?error.message:String(error));});
    return()=>{dead=true;controller.abort();cancelAnimationFrame(raf);cube?.dispose();};
  },[prepared,solve,video,theme,gradeTier,options.cube,options.logo,showAnyway,timeline.endMs,timeline.replayFrames,timeline.replayEndMs,timeline.replayStartMs,shorts,rankArtwork,onError]);
  const seek=(t:number)=>{const el=element.current;phase.current='normal';if(el){el.pause();el.playbackRate=1;el.currentTime=t/1000;}setPlaying(false);setTime(t);setCard(false);};
  return <section className="export-preview" aria-label="Export preview">
    <video ref={element} src={url} muted playsInline preload="auto" className="export-source" onLoadedMetadata={()=>seek(timeline.startMs)} onError={()=>onError('The browser cannot preview this recording.')} />
    <canvas ref={canvas} aria-label="Composited solve video preview" />
    <div className="export-transport">
      <button type="button" onClick={()=>{const el=element.current;if(!el)return;if(playing){el.pause();setPlaying(false);}else{if(card||el.currentTime*1000>=timeline.endMs-50){phase.current='normal';el.playbackRate=1;el.currentTime=timeline.startMs/1000;}
        setCard(false);void el.play().then(()=>setPlaying(true)).catch(e=>onError(String(e)));}}}>{playing?'Pause':'Play preview'}</button>
      <input aria-label="Preview position" type="range" min={timeline.startMs} max={Math.max(timeline.startMs,timeline.endMs-1000/30)} step={1000/30} value={time} onChange={e=>seek(Number(e.target.value))}/>
      <output>{(Math.max(0,time-video.markers.startMs)/1000).toFixed(2)} s</output>
      {timeline.replayFrames>0&&<button type="button" onClick={()=>{const el=element.current;if(!el)return;phase.current='replay';el.currentTime=timeline.replayStartMs/1000;el.playbackRate=SHORTS_REPLAY_SPEED;setCard(false);
        void el.play().then(()=>setPlaying(true)).catch(e=>onError(String(e)));}}>Preview 0.4× replay</button>}
      {options.endCard&&<button type="button" aria-pressed={card} onClick={()=>{seek(timeline.endMs-1000/30);setCard(true);}}>End card</button>}
    </div>
  </section>;
}
