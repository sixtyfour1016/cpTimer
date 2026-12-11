import { afterEach,beforeEach,expect,it,vi } from 'vitest';
const fake=vi.hoisted(()=>({ requests:[] as number[],added:[] as number[][],configs:[] as unknown[],outputs:[] as {state:string;cancel:ReturnType<typeof vi.fn>}[],disposed:0,returned:0,fail:false,fps:60,onAdd:()=>{},draws:[] as unknown[],fontLoads:[] as string[] }));
vi.mock('mediabunny',()=>({
  ALL_FORMATS:[],BlobSource:class{},Quality:class{},
  canEncodeAudio:async()=>true,
  Input:class {dispose(){fake.disposed++;}async getPrimaryAudioTrack(){return null;}async getPrimaryVideoTrack(){return {displayWidth:640,displayHeight:480,canDecode:async()=>true,computePacketStats:async()=>({averagePacketRate:fake.fps}),getFirstTimestamp:async()=>0};}},
  CanvasSink:class {async *canvasesAtTimestamps(ts:Iterable<number>){try{for(const t of ts){fake.requests.push(t);if(fake.fail)throw new Error('Unreadable recording');yield {canvas:{width:1920,height:1080}};}}finally{fake.returned++;}}},
  BufferTarget:class{buffer=new ArrayBuffer(16);},Mp4OutputFormat:class{},
  Output:class {state='pending';cancel=vi.fn(async()=>{this.state='canceled';});constructor(){fake.outputs.push(this);}addVideoTrack(){}addAudioTrack(){}async start(){this.state='started';}async finalize(){this.state='finalized';}},
  CanvasSource:class {constructor(_c:unknown,config:unknown){fake.configs.push(config);}async add(...args:number[]){fake.added.push(args);fake.onAdd();}close(){}},
}));
vi.mock('../src/share/draw.js',()=>({drawFrame:(_c:unknown,f:unknown)=>fake.draws.push(f)}));
import { renderVideo } from '../src/share/render.js';
import { resolveVideoTheme } from '../src/share/videoTheme.js';
import { DEFAULT_SETTINGS } from '../src/data/settings.js';
import { normaliseVideoExport } from '../src/share/options.js';
import { mapBoxToCrop } from '../src/share/follow.js';
const solve={id:'s',sessionId:'s',timeMs:100,penalty:'OK' as const,scramble:'R',finishedAt:0};
const video={solveId:'s',blob:new Blob(),mime:'video/webm',createdAt:0,markers:{inspectionStartMs:null,startMs:0,stopMs:100,durationMs:200}};
beforeEach(()=>{
  Object.assign(fake,{requests:[],added:[],configs:[],outputs:[],disposed:0,returned:0,fail:false,fps:60,onAdd:()=>{},draws:[],fontLoads:[]});
  vi.stubGlobal('OffscreenCanvas',class {constructor(public width:number,public height:number){}getContext(){return {drawImage:()=>{}};}});
  vi.stubGlobal('VideoEncoder',{isConfigSupported:async()=>({supported:true})});
  vi.stubGlobal('document',{fonts:{load:async(s:string)=>{fake.fontLoads.push(s);return [{}];},check:()=>true}});
});
afterEach(()=>vi.unstubAllGlobals());
const request=(signal:AbortSignal)=>({solve,video,theme:resolveVideoTheme(DEFAULT_SETTINGS,false),options:normaliseVideoExport({cube:false,logo:false}),showAnyway:false,signal,onProgress:vi.fn()});
it('decodes monotonically only through the cut, encodes the held end card, and releases everything',async()=>{
  const r=request(new AbortController().signal),out=await renderVideo(r);
  expect(out.fps).toBe(60);expect(out.duration).toBe(3.2);expect(out.audioIncluded).toBe(false);
  expect(fake.requests.length).toBe(12);expect(fake.requests).toEqual([...fake.requests].sort((a,b)=>a-b));
  expect(fake.added.length).toBe(192);expect(fake.added.at(-1)).toEqual([191/60,1/60]);
  expect(fake.configs[0]).toMatchObject({codec:'avc',fullCodecString:'avc1.64002a'});
  expect(fake.fontLoads.length).toBe(6);expect(fake.disposed).toBe(2);expect(fake.returned).toBe(1);
  expect(r.onProgress).toHaveBeenLastCalledWith(1);
});
it('cancels a partial MP4, closes the decoder and never reports success',async()=>{
  const controller=new AbortController();fake.onAdd=()=>controller.abort();const r=request(controller.signal);
  await expect(renderVideo(r)).rejects.toMatchObject({name:'AbortError'});
  expect(fake.outputs[0]!.cancel).toHaveBeenCalled();expect(fake.returned).toBe(1);expect(r.onProgress).not.toHaveBeenCalledWith(1);
});
it('reports unreadable media without a second decoding backend',async()=>{
  fake.fail=true;
  await expect(renderVideo(request(new AbortController().signal))).rejects.toThrow('Unreadable recording');
  expect(fake.outputs[0]!.cancel).toHaveBeenCalled();expect(fake.returned).toBe(1);
});
it('caps Short output to portrait and gives replay its own sequential decoder pass',async()=>{
  const r=request(new AbortController().signal);
  r.options=normaliseVideoExport({format:'shorts',audio:false,endCard:false,cube:false,logo:false});
  const out=await renderVideo(r);
  expect(out).toMatchObject({width:1080,height:1920,fps:60,audioIncluded:false});
  expect(fake.returned).toBe(2);
  expect(fake.requests.length).toBe(42);
  expect(fake.requests.slice(0,12)).toEqual([...fake.requests.slice(0,12)].sort((a,b)=>a-b));
  expect(fake.requests[12]).toBe(0);
  expect(fake.requests.slice(12)).toEqual([...fake.requests.slice(12)].sort((a,b)=>a-b));
  expect(fake.draws[11]).toMatchObject({replay:false});
  expect(fake.draws[12]).toMatchObject({replay:true});
  expect(fake.added[12]).toEqual([12/60,1/60]);
});
it('renders an OBS inset unchanged when fixed and keeps opening/motion boxes panel-clear when following',async()=>{
  const inset={enabled:true,x:.55,y:.2,width:.35,height:.6};
  const track=[{tMs:0,box:{x:.62,y:.38,w:.07,h:.12}},{tMs:200,box:{x:.76,y:.50,w:.07,h:.12}}];
  const fixed=request(new AbortController().signal);
  Object.assign(fixed.solve,{cameraTrack:track});
  fixed.options=normaliseVideoExport({audio:false,endCard:false,cube:false,logo:false,sourceCrop:inset,followCube:false});
  await renderVideo(fixed);
  expect(fake.draws[0]).toMatchObject({sourceCrop:{x:.55,y:.2,width:.35,height:.6}});

  fake.draws.length=0;
  const followed=request(new AbortController().signal);
  Object.assign(followed.solve,{cameraTrack:track});
  followed.options=normaliseVideoExport({audio:false,endCard:false,cube:false,logo:false,sourceCrop:inset,followCube:true,followZoom:2.8});
  await renderVideo(followed);
  const draws=fake.draws as {sourceCrop:{x:number;y:number;width:number;height:number}}[];
  const frames=[{draw:draws[0]!,box:track[0]!.box},{draw:draws[6]!,box:{x:.62+(.76-.62)*.5,y:.38+(.50-.38)*.5,w:.07,h:.12}}];
  const positions=frames.map(({draw,box})=>{
    const crop=draw.sourceCrop,local={x:(crop.x-inset.x)/inset.width,y:(crop.y-inset.y)/inset.height,
      width:crop.width/inset.width,height:crop.height/inset.height};
    const mapped=mapBoxToCrop(box,inset)!;
    const outputBox={x:(mapped.x-local.x)/local.width,y:(mapped.y-local.y)/local.height,
      w:mapped.w/local.width,h:mapped.h/local.height};
    expect(outputBox.x).toBeGreaterThanOrEqual(.17);expect(outputBox.x+outputBox.w).toBeLessThanOrEqual(.581);
    expect(outputBox.y).toBeGreaterThanOrEqual(.25);expect(outputBox.y+outputBox.h).toBeLessThanOrEqual(.75);
    return crop;
  });
  expect(positions[0]!.x).not.toBeCloseTo(positions[1]!.x);
  expect(positions.every(c=>c.x>=inset.x&&c.y>=inset.y&&c.x+c.width<=inset.x+inset.width+1e-9&&c.y+c.height<=inset.y+inset.height+1e-9)).toBe(true);
});
