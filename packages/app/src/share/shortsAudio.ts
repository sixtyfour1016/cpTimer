import { isRotation } from '@cube/engine';
import type { TimedMove } from '@cube/contracts';
import type { VideoMarkers } from '../camera/recording.js';
import { SHORTS_REPLAY_SPEED } from './options.js';
import type { Timeline } from './clock.js';
import { abortable,checkAbort } from './lifecycle.js';

export interface ShortsAudioCues { turns:readonly Blob[]; stop?:Blob }
export interface CueEvent { seconds:number; kind:'turn'|'stop'; variant:number }
export const CUE_SAMPLE_RATE=48000;
/** Use the same source clock as the cube/highlights. Only actual face turns get a cue. */
export function shortsCueEvents(t:Timeline,markers:VideoMarkers,moves:readonly TimedMove[],variantCount:number,replayOnly:boolean,stopCue:boolean):CueEvent[] {
  const events:CueEvent[]=[];
  if(!variantCount)return events;
  const normalDuration=t.normalFrames/t.fps;
  const push=(sourceMs:number,kind:CueEvent['kind'],variant:number)=>{
    if(!replayOnly&&sourceMs>=t.startMs&&sourceMs<t.endMs)events.push({seconds:(sourceMs-t.startMs)/1000,kind,variant});
    if(t.replayFrames&&sourceMs>=t.replayStartMs&&sourceMs<t.replayEndMs)events.push({
      seconds:normalDuration+(sourceMs-t.replayStartMs)/(1000*SHORTS_REPLAY_SPEED),kind,variant,
    });
  };
  let variant=0;
  for(const m of moves){
    if(isRotation(m.move)||!Number.isFinite(m.startMs)||!Number.isFinite(m.endMs)||m.startMs<0||m.endMs<m.startMs)continue;
    push(markers.startMs+(m.startMs+m.endMs)/2,'turn',(variant++)%variantCount);
  }
  if(stopCue)push(markers.stopMs,'stop',0);
  return events.sort((a,b)=>a.seconds-b.seconds);
}

/** Mix local samples without changing pitch or fetching any media. */
export async function renderShortsCues(t:Timeline,markers:VideoMarkers,moves:readonly TimedMove[],cues:ShortsAudioCues,replayOnly:boolean,signal:AbortSignal){
  const events=shortsCueEvents(t,markers,moves,cues.turns.length,replayOnly,Boolean(cues.stop));
  if(!events.length)return undefined;
  const start=replayOnly?t.normalFrames/t.fps:0;
  const duration=t.clipFrames/t.fps-start;
  if(duration>120)throw new Error('Local sound cues are limited to 2 minutes. Use a pre-synced replacement soundtrack for longer exports.');
  const context=new OfflineAudioContext(2,Math.max(1,Math.ceil(duration*CUE_SAMPLE_RATE)),CUE_SAMPLE_RATE);
  const local=(b:Blob)=>abortable(b.arrayBuffer().then(bytes=>context.decodeAudioData(bytes)),signal);
  const turns=await Promise.all(cues.turns.map(local)),stop=cues.stop?await local(cues.stop):undefined;
  const compressor=context.createDynamicsCompressor();compressor.threshold.value=-12;compressor.knee.value=12;
  compressor.connect(context.destination);
  for(const event of events){
    checkAbort(signal);
    const buffer=event.kind==='stop'?stop:turns[event.variant];
    if(!buffer)continue;
    const when=Math.max(0,event.seconds-start);
    const length=Math.min(duration-when,buffer.duration,event.kind==='stop'?1.5:.3);
    if(length<=0)continue;
    const source=context.createBufferSource(),gain=context.createGain();
    source.buffer=buffer;source.connect(gain);gain.connect(compressor);
    const level=event.kind==='stop'?.72:.46;
    gain.gain.setValueAtTime(level,when);
    gain.gain.setValueAtTime(level,when+Math.max(0,length-.012));
    gain.gain.linearRampToValueAtTime(0,when+length);
    source.start(when,0,length);
  }
  return {start,pcm:await abortable(context.startRendering(),signal)};
}
