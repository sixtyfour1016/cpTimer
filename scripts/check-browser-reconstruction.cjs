const {spawn}=require('node:child_process');
const fs=require('node:fs');const path=require('node:path');
// Set the fixture and checkpoints outside the public site. Missing assets fail the check.
const fixture = process.env.CPTIMER_RECON_FIXTURE;
const modelRoot = process.env.CPTIMER_RECON_MODELS;
if (!fixture || !modelRoot) throw new Error('Set CPTIMER_RECON_FIXTURE (fixture JSON) and CPTIMER_RECON_MODELS (model directory).');
const {chromium}=require(process.env.CPTIMER_PLAYWRIGHT_MODULE || 'playwright');
const root = path.resolve(process.argv[2] ?? 'packages/app/dist');
const base = 'http://127.0.0.1:38819';
const reference = JSON.parse(fs.readFileSync(fixture));
const clip = path.resolve(path.dirname(fixture),reference.clip);
const {createHash}=require('node:crypto');
const digest=createHash('sha256').update(fs.readFileSync(clip)).digest('hex');
if(digest!==reference.sha256)throw Error('Clip does not match the reference digest.');
const server=spawn('python3',['-m','http.server','38819','--bind','127.0.0.1','--directory',root],{stdio:'ignore'});
(async()=>{let browser;try{
 for(let i=0;i<25;i++){try{if((await fetch(base)).ok)break}catch{}await new Promise(r=>setTimeout(r,200));}
 browser=await chromium.launch({executablePath:process.env.CPTIMER_CHROMIUM,headless:false,args:['--enable-unsafe-webgpu','--ignore-gpu-blocklist','--ozone-platform=x11','--enable-features=Vulkan','--use-angle=vulkan','--disable-vulkan-surface','--disable-background-networking']});
 const context=await browser.newContext({serviceWorkers:'block'});const violations=[];
 await context.route('**/*',async r=>{const req=r.request();const url=req.url();if(req.method()!=='GET'||!url.startsWith(base+'/')){violations.push(req.method()+' '+url);return r.abort()}if(url===base+'/fixture.mp4')return r.fulfill({path:clip,contentType:'video/mp4'});return r.continue();});
 const p=await context.newPage();
 p.on('console',m=>{if(['error','warning'].includes(m.type()) || m.text().includes('Browser reconstruction:')) console.log(m.text().slice(0,700));});
 p.on('pageerror',err=>console.log('pageerror',String(err)));
 await p.goto(base);await p.locator('header.topbar .topbar-controls').waitFor({state:'visible'});
 const adapter=await p.evaluate(async()=>{const a=await navigator.gpu?.requestAdapter();return a && !a.info.isFallbackAdapter && a.info.vendor});
 if(!adapter)throw Error('Hardware WebGPU unavailable');console.log('adapter',adapter);
 await p.evaluate(async ({scramble,markers,cuberPov})=>{
  const blob=await (await fetch('/fixture.mp4')).blob();
  const db=await new Promise((res,rej)=>{const r=indexedDB.open('cube-timer');r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});
  const tx=db.transaction(['sessions','solves','videos'],'readwrite');
  const sessions=tx.objectStore('sessions').getAll();
  sessions.onsuccess=()=>{
    const sid=sessions.result.find(x=>x.event==='333').id;const at=Date.now();
    tx.objectStore('solves').put({id:'release-smoke',sessionId:sid,scramble,timeMs:markers.stopMs-markers.startMs,penalty:'OK',finishedAt:at,cuberPov});
    tx.objectStore('videos').put({solveId:'release-smoke',blob,mime:'video/mp4',markers,createdAt:at});
  };
  await new Promise((res,rej)=>{tx.oncomplete=res;tx.onabort=()=>rej(tx.error);tx.onerror=()=>rej(tx.error)});
  db.close();
 },{scramble:reference.scramble,markers:reference.markers,cuberPov:reference.cuberPov});
 await p.reload();await p.getByRole('region',{name:'Solves',exact:true}).locator('tbody tr').first().click();
 const button=p.getByRole('button',{name:'Reconstruct from video',exact:true});
 try{await button.waitFor({state:'visible',timeout:8000});}catch(e){console.log('page',p.url(),(await p.locator('body').innerText()).slice(-4000));throw e}
 const input=p.getByLabel('Local reconstruction models');
 await input.setInputFiles(['cube-bbox-640.onnx','cube-pose-256.onnx'].map(x=>path.join(modelRoot,x)));
 const status=p.getByText(/^(Done:|Couldn't reconstruct:)/);
 await status.waitFor({state:'visible',timeout:180000});
 const message=await status.textContent();console.log('result',message);
 if(!message.startsWith('Done:'))throw Error(message);
 if(violations.length)throw Error('Unexpected network requests: '+violations.join(', '));
 await p.reload();await p.getByRole('region',{name:'Solve analysis'}).waitFor({state:'visible'});
 const actual=await p.evaluate(async()=>{const db=await new Promise((res,rej)=>{const r=indexedDB.open('cube-timer');r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});const row=await new Promise((res,rej)=>{const r=db.transaction('solves').objectStore('solves').get('release-smoke');r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});db.close();return row;});

 if(actual.reconstruction?.source!=='video'||!actual.cameraPoses?.length)throw Error('Move or tilt data missing after reload.');
 console.log('saved moves',actual.reconstruction.moves.length,'poses',actual.cameraPoses.length);
 const moves=actual.reconstruction.moves.map(m=>m.move);
 const expected=[...reference.inspection_moves,...reference.move_sequence];
 const { puzzles }=await import('cubing/puzzles');
 const cube=await puzzles['3x3x3'].kpuzzle();
 const basePattern=cube.defaultPattern();
 const orientations=['','x','x2',"x'",'z',"z'"].flatMap(x=>['','y','y2',"y'"].map(y=>[x,y].filter(Boolean).join(' ')));
 const centers=basePattern.patternData.CENTERS.pieces.join(',');
 const stateKey=(pattern)=>{
   const canon=orientations.map(rotation=>pattern.applyAlg(rotation)).find(p=>p.patternData.CENTERS.pieces.join(',')===centers);
   if(!canon)throw Error('Cube center frame could not be normalized.');
   return JSON.stringify([canon.patternData.EDGES,canon.patternData.CORNERS]);
 };
 const trace=(sequence)=>{
   let p=basePattern.applyAlg(reference.scramble);
   let last=stateKey(p);
   const states=[];
   for(const token of sequence){
     p=p.applyAlg(token);
     const next=stateKey(p);
     if(next!==last)states.push(next);
     last=next;
   }
   return states;
 };
 const found=trace(moves), want=trace(expected);
 const firstMismatch=found.findIndex((state,i)=>state!==want[i]);
 if(firstMismatch!==-1||found.length!==want.length)throw Error('State-transition mismatch: first difference '+firstMismatch+', observed '+found.length+', expected '+want.length+'.');
 if(violations.length)throw Error('Unexpected network requests: '+violations.join(', '));
 console.log('Verified the recorded solve, state transitions, local replay and pose track with no uploads.');
 }finally{await browser?.close();server.kill();}
})().catch(e=>{console.error(e);process.exitCode=1});
