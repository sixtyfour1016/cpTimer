export interface AudioWindow { startFrame:number; endFrame:number; timestamp:number }
/** Calculates the exact source-sample trim and clip-relative timestamp for AAC muxing. */
export function audioSampleWindow(sampleStart:number,sampleDuration:number,clipStart:number,clipEnd:number,sampleRate:number):AudioWindow|null {
  if(![sampleStart,sampleDuration,clipStart,clipEnd,sampleRate].every(Number.isFinite)||sampleDuration<=0||clipEnd<=clipStart||sampleRate<=0)return null;
  const start=Math.max(sampleStart,clipStart),end=Math.min(sampleStart+sampleDuration,clipEnd);
  if(end<=start)return null;
  return {startFrame:Math.max(0,Math.round((start-sampleStart)*sampleRate)),endFrame:Math.max(1,Math.round((end-sampleStart)*sampleRate)),timestamp:start-clipStart};
}
