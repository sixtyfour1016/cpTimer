import { writeFile } from 'node:fs/promises';
import type { FrameObservation } from '@cube/contracts';
import { observeModelVideo, type ModelFrame } from '../model-video.node.js';

const args=process.argv.slice(2);
const articulated=args.includes('--articulated');
const startAt=args.indexOf('--start-ms'),stopAt=args.indexOf('--stop-ms');
const startMs=startAt>=0?Number(args[startAt+1]):0,stopMs=stopAt>=0?Number(args[stopAt+1]):Infinity;
const positional=args.filter((x,i)=>x!=='--articulated'&&i!==startAt&&i!==stopAt&&i!==startAt+1&&i!==stopAt+1);
const [video, models, output, python, extra] = positional;
if (!video || !models || !output || extra || !Number.isFinite(startMs)||startMs<0||!(Number.isFinite(stopMs)||stopMs===Infinity)||stopMs<=startMs) throw new Error('Usage: model-observe.node.ts VIDEO MODEL_DIR OUTPUT.json [PYTHON] [--articulated] [--start-ms N --stop-ms N]');
const observations: FrameObservation[] = [];
const geometry: (NonNullable<ModelFrame['geometry']> & {frame:number})[]=[];
let targets = 0, grids = 0, modelPoints = 0, stickers = 0, framesWithStickers = 0, midTurns=0;
for await (const f of observeModelVideo(video, models, python, articulated, {startMs,stopMs})) {
  const o = f.observation;
  const reads = o.sides.reduce((n, s) => n + s.stickers.filter(x => x.color !== null).length, 0);
  observations.push(o);
  targets += Number(f.targetFound);
  grids += Number(o.cubeFound);
  modelPoints += f.modelPoints;
  stickers += reads;
  framesWithStickers += Number(reads > 0);
  midTurns+=Number(o.midTurn===true);
  if(f.geometry)geometry.push({frame:o.frame,...f.geometry});
  if(observations.length%30===0)process.send?.({progress:Math.min(.99,observations.length/1800)});
}
const summary = { frames: observations.length, targets, grids, modelPoints, framesWithStickers, stickers,...(articulated?{midTurns}:{}) };
await writeFile(output, JSON.stringify({ summary, observations,...(articulated?{geometry}:{}) }) + '\n', { flag: 'wx', mode: 0o600 });
console.log(JSON.stringify(summary));
process.send?.({observations,summary});
if (!stickers) process.exitCode = 2;
