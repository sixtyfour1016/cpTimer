export interface ExportCodec { codec: 'avc'|'vp9'; fullCodecString: string; label: string }
export async function chooseCodec(width:number,height:number,fps:number,probe: (c:VideoEncoderConfig)=>Promise<{supported?:boolean}> = c=>VideoEncoder.isConfigSupported(c)):Promise<ExportCodec> {
  const supported=async (codec:string) => { try { return (await probe({codec,width,height,framerate:fps,bitrate:8_000_000,latencyMode:'quality'})).supported===true; } catch { return false; } };
  const high40=await supported('avc1.640028');
  if(fps<=30 && high40) return {codec:'avc',fullCodecString:'avc1.640028',label:'H.264 High 4.0 · MP4'};
  if(fps>30 && await supported('avc1.64002a')) return {codec:'avc',fullCodecString:'avc1.64002a',label:'H.264 High 4.2 · MP4'};
  if(await supported('vp09.00.41.08')) return {codec:'vp9',fullCodecString:'vp09.00.41.08',label:'VP9 · MP4 (H.264 unavailable; player support varies)'};
  throw new Error('No supported H.264 or VP9 video encoder for this size and frame rate. Try Chrome with WebCodecs enabled.');
}
