import { analyse, toSolveRecord, splitAtPickup, stepCase, stepLabel, type Step } from '@cube/coach';
import { isRotation } from '@cube/engine';
import { formatMs } from '@cube/timer';
import type { SolveRow } from '../data/db.js';
import { pairColourTags } from '../components/pair-colours.js';
import { DEFAULT_APPEARANCE_CUBE, type Palette, type CubeFace } from '../cube/appearance.js';
import { moveText } from '../notation.js';
const COLOUR_FACE: Record<string,CubeFace> = { white:'U',yellow:'D',green:'F',blue:'B',red:'R',orange:'L' };
export function stepIdentity(step: Step, pairTag: string | undefined, started: boolean, palette: Palette) {
  const label = stepLabel(step);
  if(!started || !step.caseName) return { label, chips:[] as string[] };
  const cross = /^(x*)cross$/.test(step.step);
  const pair = step.step.startsWith('f2l-');
  const tag = cross ? stepCase(step) : pair ? pairTag : undefined;
  const chips = (tag?.split(/[- +]+/) ?? []).flatMap(c => COLOUR_FACE[c] ? [palette[COLOUR_FACE[c]!]] : []);
  const caseTag = !cross && !pair ? stepCase(step) : undefined;
  return { label: caseTag ? `${label} ${caseTag.replace(new RegExp(`^${label}\\s*`),'')}` : label, chips };
}
export function prepareContent(solve: SolveRow) {
  const shown = solve.notationMoves ?? solve.reconstruction?.moves;
  const splitShown = shown ? splitAtPickup(shown) : { prefix: [], moves: [] };
  const inspection = splitShown.prefix;
  const record = solve.reconstruction ? toSolveRecord({ ...solve, reconstruction: solve.reconstruction }) : null;
  const analysis = record ? analyse(record) : null;
  const tags = analysis&&record ? pairColourTags(record,analysis.splits) : new Map<number,string>();
  const moves = shown ? splitShown.moves : [];
  const groups = (analysis?.splits ?? []).map(() => [] as number[]);
  moves.forEach((m,i) => { const found=analysis?.splits.findIndex(s=>s.endMs>=m.endMs) ?? -1; groups[found<0?groups.length-1:found]?.push(i); });
  const inspectionAlg=inspection.map(m=>moveText(m.move,'w')).join(' ');
  return { solve, analysis, moves, inspection, inspectionAlg, groups, tags, reliability: !record ? 'absent' as const : record.solved ? 'solved' as const : 'unsolved' as const };
}
export type PreparedContent = ReturnType<typeof prepareContent>;
export interface EndCardRow { label:string; detail?:string; chips:string[]; moves:string[]; timeMs:number|null; turns:number|null; tps:number|null }
export function contentAt(p: PreparedContent, timerMs: number, showAnyway=false, palette=DEFAULT_APPEARANCE_CUBE.palette) {
  const elapsedMs=Math.max(0,Math.min(p.solve.timeMs,timerMs));
  const showMoves=p.reliability==='solved'||(p.reliability==='unsolved'&&showAnyway);
  const completed = p.moves.filter(m=>m.endMs<=elapsedMs && timerMs>=0);
  const turns=completed.filter(m=>!isRotation(m.move)).length;
  const currentMove=p.moves.findIndex(m=>m.startMs<=timerMs && m.endMs>timerMs);
  const rows=(p.analysis?.splits ?? []).map((step,i)=> {
    const state=timerMs>=step.endMs?'done' as const:timerMs>=step.startMs?'current' as const:'upcoming' as const;
    const duration=step.recognitionMs+step.executionMs;
    return { step, stepIndex:i, state, ...stepIdentity(step,p.tags.get(i),state!=='upcoming',palette),
      timeMs:state==='done'?duration:state==='current'?Math.max(0,Math.min(duration,timerMs-step.startMs)):null,
      turns:step.moveCount, tps:duration>0?step.moveCount/(duration/1000):0,
      moves:p.groups[i]!.map(index=>({ text:moveText(p.moves[index]!.move,'w'), rotation:isRotation(p.moves[index]!.move), opacity:p.moves[index]!.confidence<.6?.6:1, state:index===currentMove?'current':p.moves[index]!.endMs<=timerMs?'done':'upcoming' })) };
  });
  return { elapsedMs,turns,tps:turns && elapsedMs>0?turns/(elapsedMs/1000):0,rotations:completed.length-turns,currentMove,rows,showMoves,inspectionAlg:p.inspectionAlg,inspecting:timerMs<0 };
}
/** The live overlay is intentionally compact: only the active step and its immediate successor. */
export function liveRowsAt(p:PreparedContent,timerMs:number,showAnyway=false,palette=DEFAULT_APPEARANCE_CUBE.palette){
  const frame=contentAt(p,timerMs,showAnyway,palette),current=frame.rows.findIndex(r=>r.state==='current');
  const firstUpcoming=frame.rows.findIndex(r=>r.state==='upcoming');
  const start=current>=0?current:firstUpcoming>=0?firstUpcoming:Math.max(0,frame.rows.length-1);
  return {...frame,rows:frame.rows.slice(start,start+2)};
}
/** End-card solution, with the inspection rotations separated from timed solve steps. */
export function endCardRows(p:PreparedContent,showAnyway=false,palette=DEFAULT_APPEARANCE_CUBE.palette):EndCardRow[]{
  const frame=contentAt(p,Infinity,showAnyway,palette);if(!frame.showMoves)return [];
  return [
    ...(p.inspection.length?[{label:'Inspection',chips:[],moves:p.inspection.map(m=>moveText(m.move,'w')),timeMs:null,turns:null,tps:null}]:[]),
    ...frame.rows.map(r=>{
      const label=stepLabel(r.step);
      const isCross=/^x*cross$/.test(r.step.step);
      const isPair=r.step.step.startsWith('f2l-');
      const tag=r.step.step==='auf'||isCross||isPair ? undefined : stepCase(r.step);
      const detail=r.step.step==='pll' && tag && /^[A-Z][a-d]?$/.test(tag) ? `${tag} Perm` : tag;
      return {label,detail,chips:r.chips,moves:r.moves.map(m=>m.text),timeMs:r.timeMs,turns:r.turns,tps:r.tps};
    }),
  ];
}
export type FrameContent = ReturnType<typeof contentAt>;
export const resultText = (solve: SolveRow) => solve.penalty==='DNF'?`DNF(${formatMs(solve.timeMs,{decimals:2})})`:`${formatMs(solve.timeMs+(solve.penalty==='+2'?2000:0),{decimals:2})}${solve.penalty==='+2'?' +2':''}`;
export function exportFilename(solve: SolveRow): string {
  const d=new Date(solve.finishedAt);
  const date=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  return `cpTimer-${resultText(solve).replace(/ /g,'')}-${date}.mp4`;
}
