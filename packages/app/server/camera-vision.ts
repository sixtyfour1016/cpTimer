import { fork, spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline';
import { mkdir, mkdtemp, open, readFile, rm } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FrameObservation } from '@cube/contracts';
import { ModelObservationTracker, type ModelPacket } from '../../vision/src/model-video.node.js';

const PREFIX='/api/cptimer-vision',MAX_CLIP=100*1024*1024,MAX_FRAME=5*1024*1024;
const clipRunner=fileURLToPath(new URL('../../vision/src/cli/model-observe.node.ts',import.meta.url));
const adapter=fileURLToPath(new URL('../../vision/model-runtime/model_frames.py',import.meta.url));
const modelDir=process.env.CPTIMER_MODELS_DIR||join(process.env.XDG_DATA_HOME||join(homedir(),'.local','share'),'cptimer','models');
const py=process.env.CPTIMER_VISION_PYTHON||'python3';
type Job={state:'running';progress:number}|{state:'done';observations:FrameObservation[]}|{state:'error';error:string};
function reply(res:ServerResponse,code:number,value:unknown){if(res.destroyed)return;res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(value));}
function local(req:IncomingMessage){const host=req.headers.host??'';return /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/.test(host)&&['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress??'')&&(!req.headers.origin||req.headers.origin==='http://'+host)&&!['cross-site','same-site'].includes(req.headers['sec-fetch-site']??'');}
async function readBody(req:IncomingMessage,limit:number){const chunks:Buffer[]=[];let size=0;for await(const b0 of req){const b=Buffer.from(b0);size+=b.length;if(size>limit)throw Error('limit');chunks.push(b);}return Buffer.concat(chunks,size);}
function executable(bin:string,args:string[]){return spawnSync(bin,args,{stdio:'ignore',timeout:2500}).status===0;}

class ModelWorker{
 private child?:ReturnType<typeof spawn>;private ready?:Promise<Record<string,string[]>>;private pending?:{resolve:(v:any)=>void;reject:(e:Error)=>void};private busy=false;
 start(){if(this.ready)return this.ready;this.ready=new Promise<Record<string,string[]>>((resolve,reject)=>{
  const child=spawn(py,['-B','-E','-s',adapter,'@live',modelDir],{stdio:['pipe','pipe','pipe']});this.child=child;let stderr='';let initialized=false;
  child.stderr.setEncoding('utf8').on('data',x=>stderr=(stderr+x).slice(-1000));
  createInterface({input:child.stdout,crlfDelay:Infinity}).on('line',line=>{let v:any;try{v=JSON.parse(line);}catch{return this.fail(new Error('Invalid model worker reply.'),initialized,reject);}
   if(!initialized){if(v.ready){initialized=true;resolve(v.providers??{});}else this.fail(new Error(v.error||'Could not initialize ONNX models.'),false,reject);return;}
   const p=this.pending;this.pending=undefined;this.busy=false;if(p){if(v.error)p.reject(new Error(v.error));else p.resolve(v);}
  });
  child.on('error',e=>{this.fail(e,initialized,reject);});child.on('close',code=>{const e=new Error(stderr||`ONNX worker exited (${code})`);this.fail(e,initialized,reject);this.child=undefined;this.ready=undefined;});
 });return this.ready;}
 private fail(e:Error,initialized:boolean,reject:(e:Error)=>void){if(!initialized)reject(e);this.pending?.reject(e);this.pending=undefined;this.busy=false;}
 async send(v:object){await this.start();if(this.busy)throw Object.assign(Error('Vision is processing a frame; retry shortly.'),{status:429});const child=this.child;if(!child?.stdin)throw Error('Vision worker not running.');this.busy=true;return new Promise<any>((resolve,reject)=>{this.pending={resolve,reject};child.stdin!.write(JSON.stringify(v)+'\n',e=>{if(e){this.pending=undefined;this.busy=false;reject(e);}});});}
 async close(){const c=this.child;if(!c?.stdin)return;c.stdin.end();await new Promise<void>(resolve=>{if(c.exitCode!==null)return resolve();c.once('close',()=>resolve());setTimeout(()=>{c.kill('SIGTERM');resolve();},2500).unref();});}
}

async function mediaKind(f:string){const file=await open(f);try{const b=Buffer.alloc(12);if((await file.read(b)).bytesRead<12)return null;if(b.toString('ascii',4,8)==='ftyp')return'mov';if(b.readUInt32BE(0)===0x1a45dfa3)return'matroska';return null;}finally{await file.close();}}
interface VisionState {worker:ModelWorker;jobs:Map<string,Job>;children:Set<ReturnType<typeof fork>>;livePose:ModelObservationTracker;liveFrame:number;processingClip:boolean;ffmpeg?:boolean}
const stateKey=Symbol.for('cptimer.independent-vision.v1');
function visionState():VisionState {
 const root=globalThis as unknown as Record<symbol,VisionState|undefined>;
 return root[stateKey]??=( {worker:new ModelWorker(),jobs:new Map(),children:new Set(),livePose:new ModelObservationTracker(),liveFrame:0,processingClip:false} );
}
export function cameraVision(){
 const state=visionState(),{worker,jobs,livePose}=state;
 const media=()=>state.ffmpeg??=executable('ffmpeg',['-version']);
 const middleware=(req:IncomingMessage,res:ServerResponse,next:()=>void)=>{
  const route=(req.url??'').split('?')[0]!;if(!route.startsWith(PREFIX+'/'))return next();
  if(!local(req)){req.resume();return reply(res,403,{error:'Vision accepts only local same-origin requests.'});}
  if(req.method==='GET'&&route===PREFIX+'/health'){
   if(!media())return reply(res,503,{ok:false,backend:'cptimer-models-cptimer-fitter',error:'Install FFmpeg before using camera vision.'});
   void worker.start().then(providers=>reply(res,200,{ok:true,backend:'cptimer-models-cptimer-fitter',live:true,providers}),e=>reply(res,503,{ok:false,backend:'cptimer-models-cptimer-fitter',error:String(e.message).slice(0,300)}));return;
  }
  if(req.method==='POST'&&route===PREFIX+'/reset'){void worker.send({reset:true}).then(()=>{livePose.reset();state.liveFrame=0;reply(res,200,{ok:true});},e=>reply(res,503,{error:String(e.message)}));return;}
  if(req.method==='POST'&&route===PREFIX+'/frame'){
   req.setTimeout(20_000,()=>req.destroy(new Error('frame upload timed out')));
   void(async()=>{try{
    const t=Number(req.headers['x-t-ms']);if(!Number.isFinite(t)||t<0)throw Object.assign(Error('Invalid camera-frame timestamp.'),{status:400});
    const b=await readBody(req,MAX_FRAME);if(b.length<4||b[0]!==0xff||b[1]!==0xd8||b.at(-2)!==0xff||b.at(-1)!==0xd9)throw Object.assign(Error('Expected a complete JPEG frame.'),{status:415});
    const frame=state.liveFrame++;const p=await worker.send({jpeg:b.toString('base64'),frame,tMs:t});if(p.error)throw Error('Model worker could not read the camera frame.');
    const f=livePose.process(p as ModelPacket);const o=f.observation as FrameObservation & {cubeBox?:{x:number;y:number;w:number;h:number}};
    const source=(p.sourceSize??[0,0]) as [number,number];
    if(f.geometry&&source[0]!>0&&source[1]!>0){
     const tr=f.geometry.crop,g=f.geometry.stickers.filter(s=>s.visible).flatMap(s=>s.quad.map(([x,y])=>[(x-tr[3]!)/tr[2]!+tr[0]!,(y-tr[4]!)/tr[2]!+tr[1]!]));
     if(g.length){const xs=g.map(a=>a[0]!),ys=g.map(a=>a[1]!),x0=Math.max(0,Math.min(...xs)/source[0]!),y0=Math.max(0,Math.min(...ys)/source[1]!);o.cubeBox={x:x0,y:y0,w:Math.min(1-x0,(Math.max(...xs)-Math.min(...xs))/source[0]!),h:Math.min(1-y0,(Math.max(...ys)-Math.min(...ys))/source[1]!)};}
    }
    reply(res,200,{observations:[o],poses:[]});
   }catch(e:any){reply(res,e.status??(e.message==='limit'?413:503),{error:e.message==='limit'?'Frame exceeds the 5 MiB limit.':String(e.message).slice(0,250)});}})();return;
  }
  const jobPrefix=PREFIX+'/clip/';if(req.method==='GET'&&route.startsWith(jobPrefix)){const id=route.slice(jobPrefix.length);return reply(res,jobs.has(id)?200:404,jobs.get(id)??{error:'Unknown clip.'});}
  if(req.method!=='POST'||(route!==PREFIX+'/clip'&&route!==PREFIX+'/calibration')){req.resume();return reply(res,404,{error:'Unsupported cpTimer vision endpoint.'});}
  const calibrate=route===PREFIX+'/calibration';if(!media()||state.processingClip){req.resume();return reply(res,state.processingClip?429:503,{error:state.processingClip?'One clip is already running.':'Install FFmpeg before using camera vision.'});}
  const sh=req.headers['x-start-ms'],eh=req.headers['x-stop-ms'];const start=sh===undefined&&calibrate?0:Number(sh),stop=eh===undefined&&calibrate?1000:Number(eh);
  if(!Number.isFinite(start)||!Number.isFinite(stop)||start<0||stop<=start||stop-start>43_000||stop>180_000){req.resume();return reply(res,400,{error:'Provide a valid clip window up to 43 seconds.'});}
  if(Number(req.headers['content-length'])>MAX_CLIP){req.resume();return reply(res,413,{error:'Clip exceeds the 100 MiB limit.'});}
  state.processingClip=true;req.setTimeout(60_000,()=>req.destroy(new Error('clip upload timed out')));void(async()=>{let dir:string|undefined;let child:ReturnType<typeof fork>|undefined;let timer:ReturnType<typeof setTimeout>|undefined;let jobId:string|undefined;
   try{const cache=process.env.XDG_CACHE_HOME||join(homedir(),'.cache');await mkdir(cache,{recursive:true,mode:0o700});dir=await mkdtemp(join(cache,'cptimer-clip-'));const file=join(dir,'capture');const data=await readBody(req,MAX_CLIP);if(data.length<12)throw Object.assign(Error('Invalid clip.'),{status:415});const fh=await open(file,'wx',0o600);try{await fh.writeFile(data);}finally{await fh.close();}
    const kind=await mediaKind(file);if(!kind)throw Object.assign(Error('Expected a WebM or MP4 clip.'),{status:415});await worker.start();const id=randomUUID();jobId=id;while(jobs.size>=3)jobs.delete(jobs.keys().next().value!);jobs.set(id,{state:'running',progress:0});
    child=fork(clipRunner,[file,modelDir,join(dir,'observations.json'),py,'--articulated','--start-ms',String(start),'--stop-ms',String(stop)],{execArgv:['--import','tsx'],stdio:['ignore','ignore','inherit','ipc']});state.children.add(child);reply(res,202,{id});timer=setTimeout(()=>child?.kill('SIGTERM'),180000);timer.unref();
    await new Promise<void>((done,reject)=>{child!.on('message',(m:any)=>{if(m.observations)jobs.set(id,{state:'done',observations:m.observations});else if(Number.isFinite(m.progress))jobs.set(id,{state:'running',progress:m.progress});});child!.once('error',reject);child!.once('close',code=>code===0?done():reject(Error(`Vision worker exited with ${code}`)));});
    if(jobs.get(id)?.state==='running'){const output=JSON.parse(await readFile(join(dir,'observations.json'),'utf8'));jobs.set(id,{state:'done',observations:output.observations});}setTimeout(()=>jobs.delete(id),15*60_000).unref();
   }catch(e:any){if(jobId)jobs.set(jobId,{state:'error',error:'cpTimer vision could not fit this clip; try a closer, steadier view.'});if(!res.headersSent&&!res.destroyed)reply(res,e.status??(e.message==='limit'?413:400),{error:e.message==='limit'?'Clip exceeds the 100 MiB limit.':String(e.message).slice(0,250)});}finally{req.setTimeout(0);if(timer)clearTimeout(timer);if(child){state.children.delete(child);if(child.exitCode===null)child.kill('SIGTERM');}if(dir)await rm(dir,{recursive:true,force:true}).catch(()=>{});state.processingClip=false;}
  })();
 };
 return Object.assign(middleware,{close:async()=>{for(const c of state.children)c.kill('SIGTERM');state.children.clear();await worker.close();}});
}
