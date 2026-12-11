import { useCallback,useEffect,useMemo,useRef,useState } from 'react';
import type { SolveRow,VideoRow } from '../data/db.js';
import { Modal } from './Modal.js';
import { normaliseVideoExport,type ShortsMetadata,type VideoExportOptions } from '../share/options.js';
import { resolveVideoTheme,type VideoTheme } from '../share/videoTheme.js';
import { prepareContent,exportFilename } from '../share/content.js';
import { readExportSettings,rememberExportOptions } from '../share/settings.js';
import { inspectVideo,renderVideo,type RenderedVideo } from '../share/render.js';
import { ExportPreview } from '../share/Preview.js';
import type { SolveGrade } from './solve-grade.js';
import './ExportVideoDialog.css';
export function ExportVideoDialog({solve,video,grade,onClose}:{solve:SolveRow;video:VideoRow;grade?:SolveGrade;onClose:()=>void}) {
  const [theme,setTheme]=useState<VideoTheme>(),[options,setOptions]=useState(normaliseVideoExport),[showAnyway,setShowAnyway]=useState(false);
  const [includeGrade,setIncludeGrade]=useState(true);
  const [loadedSettings,setLoadedSettings]=useState(false);
  const [shortsMetadata,setShortsMetadata]=useState<ShortsMetadata>({});
  const [rankArtwork,setRankArtwork]=useState<File>(),[replacementAudio,setReplacementAudio]=useState<File>();
  const [turnSounds,setTurnSounds]=useState<File[]>([]),[stopSound,setStopSound]=useState<File>();
  const hasCues=turnSounds.length>0;
  const shorts=options.format==='shorts';
  const exportGrade=!shorts&&includeGrade?grade:undefined;
  const [error,setError]=useState(''),[saveError,setSaveError]=useState(''),[busy,setBusy]=useState(false),[progress,setProgress]=useState(0),[codec,setCodec]=useState('Checking encoder…');
  const [ready,setReady]=useState(false),[audioAvailable,setAudioAvailable]=useState(false),[result,setResult]=useState<RenderedVideo>(),[url,setUrl]=useState('');
  const run=useRef<AbortController|null>(null),alive=useRef(true);
  const prepared=useMemo(()=>{try{return prepareContent(solve);}catch{return null;}},[solve]);
  const previewError=useCallback((s:string)=>setError(s),[]);
  useEffect(()=>{
    alive.current=true;const controller=new AbortController();
    void readExportSettings().then(settings=>{
      if(controller.signal.aborted)return;
      setTheme(resolveVideoTheme(settings,matchMedia('(prefers-color-scheme: dark)').matches));setOptions(normaliseVideoExport(settings.videoExport));setLoadedSettings(true);
    }).catch(e=>{if(!controller.signal.aborted)setError(String(e));});

    return()=>{alive.current=false;controller.abort();run.current?.abort();};
  },[video]);
  useEffect(()=>{
    if(!loadedSettings)return;
    const controller=new AbortController();setReady(false);
    void inspectVideo(video,controller.signal,options.format).then(info=>{
      if(controller.signal.aborted)return;
      setAudioAvailable(info.hasAudio);
      setCodec(`${info.codec.label} · ${info.width}×${info.height} · ${info.fps} fps · ${info.hasAudio?'recorded audio available':'no recorded audio'}`);
      setReady(true);
    }).catch(e=>{if(!controller.signal.aborted){setCodec('Encoder unavailable');setError(e instanceof Error?e.message:String(e));}});
    return()=>controller.abort();
  },[video,options.format,loadedSettings]);
  useEffect(()=>{if(!result){setUrl('');return;}const u=URL.createObjectURL(result.blob);setUrl(u);return()=>URL.revokeObjectURL(u);},[result]);
  const change=(patch:Partial<VideoExportOptions>)=>{
    const next=normaliseVideoExport({...options,...patch});setOptions(next);setResult(undefined);
    void rememberExportOptions(next).catch(e=>{if(alive.current)setSaveError(`Could not remember options: ${String(e)}`);});
  };
  const changeSourceCrop=(patch:Partial<VideoExportOptions['sourceCrop']>)=>change({sourceCrop:{...options.sourceCrop,...patch}});
  const render=async()=>{
    if(!theme||run.current)return;
    const controller=new AbortController();run.current=controller;setBusy(true);setError('');setProgress(0);setResult(undefined);
    try{
      const out=await renderVideo({solve,video,theme,options:{...options},grade:exportGrade,shortsMetadata,rankArtwork,replacementAudio,soundCues:hasCues?{turns:turnSounds,stop:stopSound}:undefined,showAnyway,signal:controller.signal,onProgress:f=>{if(alive.current&&!controller.signal.aborted)setProgress(f);},onCodec:c=>{if(alive.current&&!controller.signal.aborted)setCodec(c.label);}});
      if(alive.current&&!controller.signal.aborted)setResult(out);
    }catch(e){if(alive.current&&!controller.signal.aborted)setError(e instanceof Error?e.message:String(e));}
    finally{if(run.current===controller){run.current=null;if(alive.current)setBusy(false);}}
  };
  const file=useMemo(()=>result?new File([result.blob],exportFilename(solve),{type:'video/mp4'}):null,[result,solve]);
  let canShare=false;try{canShare=Boolean(file&&navigator.canShare?.({files:[file]}));}catch{/* unsupported */}
  const close=()=>{run.current?.abort();onClose();};
  return <Modal open onClose={close} title="Export video" className="export-dialog">
    <div className="export-content">
    <p>Render an MP4 on this device. Nothing is uploaded.</p>
    {!prepared?<p role="alert">This reconstruction cannot be read. Export is unavailable.</p>:<>
      {prepared.reliability!=='solved'&&<p role="status">{prepared.reliability==='absent'?'No reconstruction: the export shows the timer, without moves or cube.':'The reconstruction does not reach solved. Moves, splits, turn counts and cube are hidden by default.'}</p>}
      <fieldset disabled={busy||!theme} className="export-options">
        <label>Format<select value={options.format} onChange={e=>change({format:e.target.value as VideoExportOptions['format']})}><option value="standard">Original format</option><option value="shorts">Competition Short (9:16)</option></select></label>
        {shorts&&<>
          <label>Short title<input type="text" maxLength={100} value={shortsMetadata.title??''} placeholder="Cuber · Event" onChange={e=>{setShortsMetadata({...shortsMetadata,title:e.target.value});setResult(undefined);}}/></label>
          <label>Subtitle<input type="text" maxLength={120} value={shortsMetadata.subtitle??''} placeholder="Date · Credit" onChange={e=>{setShortsMetadata({...shortsMetadata,subtitle:e.target.value});setResult(undefined);}}/></label>
          <label><input type="checkbox" checked={options.slowReplay} onChange={e=>change({slowReplay:e.target.checked})}/>Add 0.4× replay</label>
          {prepared.reliability==='solved'&&solve.penalty==='OK'&&<label><input type="checkbox" checked={options.showcaseRank&&options.endCard} disabled={!options.endCard} onChange={e=>change({showcaseRank:e.target.checked})}/>Show S rank (competition showcase, not a personal grade)</label>}
          {options.showcaseRank&&options.endCard&&prepared.reliability==='solved'&&solve.penalty==='OK'&&<label>Optional local S badge<input type="file" accept="image/png,image/webp,image/jpeg" onChange={e=>{setRankArtwork(e.target.files?.[0]);setResult(undefined);}}/></label>}
          <label>Optional replacement soundtrack<input type="file" accept="audio/*,.wav,.m4a,.mp3,.ogg,.webm" onChange={e=>{setReplacementAudio(e.target.files?.[0]);setResult(undefined);}}/></label>
          {!replacementAudio&&prepared.reliability==='solved'&&<>
            <label>Local turn sounds (optional, up to 12)<input type="file" multiple accept="audio/*,.wav,.m4a,.mp3,.ogg" onChange={e=>{setTurnSounds(Array.from(e.target.files??[]).slice(0,12));setResult(undefined);}}/></label>
            <label>Local timer-stop sound (optional)<input type="file" accept="audio/*,.wav,.m4a,.mp3,.ogg" disabled={!hasCues} onChange={e=>{setStopSound(e.target.files?.[0]);setResult(undefined);}}/></label>
          </>}
          <small>{replacementAudio?'The local soundtrack replaces recorded audio; it must start at the beginning of the export.':hasCues?'Local sounds follow the reconstruction timing. If recorded sound is enabled, it is kept on the normal-speed pass.':options.slowReplay?'Recorded sound covers the normal-speed pass. Add local turn sounds or a synced soundtrack for the replay.':'No music is added. Choose a synced soundtrack if recorded turns are not clear.'}</small>
        </>}
        <label>Panel opacity: {Math.round(options.opacity*100)}%<input type="range" min={40} max={95} value={Math.round(options.opacity*100)} onChange={e=>change({opacity:Number(e.target.value)/100})}/></label>
        {theme&&Math.max(options.opacity,theme.minimumOpacity)>options.opacity+.001&&<small>Raised to {Math.ceil(theme.minimumOpacity*100)}% for readable text over light and dark footage.</small>}
        <label>Start at<select value={options.startAt} onChange={e=>change({startAt:e.target.value as VideoExportOptions['startAt']})}><option value="pickup">Pickup (1 s before)</option><option value="inspection">Whole inspection</option></select></label>
        <label><input type="checkbox" aria-label="Include recorded audio" checked={options.audio&&audioAvailable&&!(shorts&&replacementAudio)} disabled={!audioAvailable||Boolean(shorts&&replacementAudio)} onChange={e=>change({audio:e.target.checked})}/>{audioAvailable?'Include recorded audio':'No audio track in this recording'}</label>
        <label><input type="checkbox" aria-label="Follow cube" checked={options.followCube&&Boolean(solve.cameraTrack?.length)} disabled={!solve.cameraTrack?.length} onChange={e=>change({followCube:e.target.checked})}/>Follow cube</label>
        <label>Follow zoom limit: {options.followZoom.toFixed(1)}×<input aria-label="Follow zoom" type="range" min={1} max={2.8} step={.1} value={options.followZoom} disabled={!options.followCube||!solve.cameraTrack?.length} onChange={e=>change({followZoom:Number(e.target.value)})}/></label>
        {options.followCube&&Boolean(solve.cameraTrack?.length)&&<small>Zoom is reduced when needed to keep the tracked cube clear of the header and step panel.</small>}
        <label><input type="checkbox" aria-label="Crop source" checked={options.sourceCrop.enabled} onChange={e=>changeSourceCrop({enabled:e.target.checked})}/>Crop source (OBS/VDO.Ninja inset)</label>
        {options.sourceCrop.enabled&&<div className="source-crop-controls" aria-label="Manual source crop">
          <small>Trim to the camera area in your recording before fixed framing or cube following. Adjust these if the scene background makes automatic framing ambiguous.</small>
          <label>Left edge · {Math.round(options.sourceCrop.x*100)}%<input aria-label="Source crop left" type="range" min={0} max={90} step={1} value={Math.round(options.sourceCrop.x*100)} onChange={e=>{const x=Number(e.target.value)/100;changeSourceCrop({x,width:Math.min(options.sourceCrop.width,1-x)});}}/></label>
          <label>Top edge · {Math.round(options.sourceCrop.y*100)}%<input aria-label="Source crop top" type="range" min={0} max={90} step={1} value={Math.round(options.sourceCrop.y*100)} onChange={e=>{const y=Number(e.target.value)/100;changeSourceCrop({y,height:Math.min(options.sourceCrop.height,1-y)});}}/></label>
          <label>Width · {Math.round(options.sourceCrop.width*100)}%<input aria-label="Source crop width" type="range" min={10} max={Math.round((1-options.sourceCrop.x)*100)} step={1} value={Math.round(options.sourceCrop.width*100)} onChange={e=>changeSourceCrop({width:Number(e.target.value)/100})}/></label>
          <label>Height · {Math.round(options.sourceCrop.height*100)}%<input aria-label="Source crop height" type="range" min={10} max={Math.round((1-options.sourceCrop.y)*100)} step={1} value={Math.round(options.sourceCrop.height*100)} onChange={e=>changeSourceCrop({height:Number(e.target.value)/100})}/></label>
        </div>}
        {([['endCard','End card'],['cube','Show the 3D cube'],['logo','Show the logo']] as const).map(([key,label])=><label key={key}><input type="checkbox" checked={options[key]} onChange={e=>change({[key]:e.target.checked})}/>{label}</label>)}
        {!shorts&&grade&&<label><input type="checkbox" checked={includeGrade&&options.endCard} disabled={!options.endCard} onChange={e=>{setIncludeGrade(e.target.checked);setResult(undefined);}}/>Include personal grade on end card</label>}
        {!solve.cameraTrack?.length&&<small>{solve.reconstruction?.source==='video'?'No cube track is saved for this reconstruction. Reconstruct this solve again from video to enable following.':'Cube following requires a video reconstruction.'}</small>}
        {prepared.reliability==='unsolved'&&<label><input type="checkbox" checked={showAnyway} onChange={e=>{setShowAnyway(e.target.checked);setResult(undefined);}}/>Show moves anyway</label>}
      </fieldset>
      {theme&&!busy&&<ExportPreview solve={solve} video={video} grade={exportGrade} theme={theme} options={options} shortsMetadata={shortsMetadata} rankArtwork={rankArtwork} showAnyway={showAnyway} onError={previewError}/>}
      <p className="export-codec" role="status">{codec}</p>
      {busy?<div className="export-progress"><progress aria-label="Rendering video" value={progress} max={1}/><output>{Math.floor(progress*100)}%</output><button type="button" onClick={()=>run.current?.abort()}>Cancel</button></div>:<button type="button" disabled={!ready||!theme} onClick={()=>void render()}>Render</button>}
      {result&&url&&<div className="export-result"><p>Rendered in {result.renderSeconds.toFixed(1)} s · clip {result.duration.toFixed(2)} s · {(result.blob.size/1e6).toFixed(1)} MB · {result.width}×{result.height} · {result.fps} fps · {result.audioIncluded?`${result.audioCodec?.toUpperCase()} audio`:'silent'}</p><a className="button" download={exportFilename(solve)} href={url}>Download MP4</a>{canShare&&<button type="button" onClick={()=>{if(file)void navigator.share({files:[file]}).catch(e=>{if(alive.current&&e?.name!=='AbortError')setError(String(e));});}}>Share</button>}<video controls playsInline src={url} aria-label="Rendered MP4"/></div>}
    </>}
    {error&&<p role="alert">{error}</p>}{saveError&&<p role="alert">{saveError}</p>}
    </div>
    <footer className="export-dialog-footer">
      <button type="button" onClick={close}>Close</button>
    </footer>
  </Modal>;
}
