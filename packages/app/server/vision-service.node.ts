import { createServer } from 'node:http';
import { cameraVision } from './camera-vision.js';

const port=Number(process.env.CPTIMER_VISION_PORT??8770);
if(!Number.isInteger(port)||port<1||port>65535)throw new Error('CPTIMER_VISION_PORT must be a valid TCP port.');
const middleware=cameraVision();
const server=createServer((req,res)=>middleware(req,res,()=>{res.writeHead(404).end();}));
server.listen(port,'127.0.0.1',()=>console.log(`cpTimer model service listening on http://127.0.0.1:${port}`));
let closing=false;
for(const sig of ['SIGINT','SIGTERM'] as const)process.once(sig,()=>{
 if(closing)return;closing=true;
 server.close();
 const force=setTimeout(()=>process.exit(1),5000);force.unref();
 void middleware.close().then(()=>{clearTimeout(force);process.exit(0);},()=>process.exit(1));
});
