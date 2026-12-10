import { analyse, PAUSE_MS, toSolveRecord, type SolveAnalysis } from '@cube/coach';
import { isRotation } from '@cube/engine';
import type { SolveRecord } from '@cube/contracts';
import type { Solve } from '@cube/timer';

export const GRADE_MIN=12;
export const GRADE_LIMIT=50;
export type GradeTier='S'|'A'|'B'|'C';
export interface GradeMetrics { earlyTurns:number; pauseShare:number; turningTps:number }
export interface SolveGrade {
  tier:GradeTier;
  sampleSize:number;
  metrics:GradeMetrics;
  median:GradeMetrics;
  approximate:boolean;
}
export interface GradeResult { grade:SolveGrade|null; eligible:boolean; sampleSize:number }

/** Standard personal 3×3 solves only. Archive reconstructions and penalty results are skipped. */
export function canGradeSolve(solve:Solve):boolean {
  return solve.penalty==='OK' && (solve.scrambleType===undefined||solve.scrambleType==='wca')
    && Boolean(solve.reconstruction?.moves.length) && solve.reconstruction?.source!=='archive'
    && Number.isFinite(solve.timeMs) && solve.timeMs>0;
}

export function gradeMetrics(record:SolveRecord,a:SolveAnalysis):GradeMetrics|null {
  if(!record.solved)return null;
  const cross=a.splits.findIndex(s=>/^(x*)cross$/.test(s.step));
  const last=a.splits.findIndex(s=>s.pairNumbers?.includes(4));
  if(cross<0||last<=cross||a.splits[last]!.endMs<=0)return null;
  // No credit for last-layer skips when comparing route length.
  const earlyTurns=a.splits.slice(cross,last+1).reduce((sum,s)=>sum+s.moveCount,0);
  const moves=record.moves;
  const stop=record.events.timerStopMs;
  if(stop===undefined||!Number.isFinite(stop)||earlyTurns<4)return null;
  let previous=0,reliable=0;
  for(const m of moves){
    // End timestamps must represent actual successive turns, not a bulk import.
    if(!Number.isFinite(m.startMs)||!Number.isFinite(m.endMs)||m.startMs<0||
       m.startMs>m.endMs||m.endMs<previous||m.endMs>stop+150)return null;
    if(m.endMs>previous&&m.confidence>=.6)reliable++;
    previous=m.endMs;
  }
  if(reliable<moves.length*.85)return null;
  const faceTurns=moves.filter(m=>!isRotation(m.move));
  if(faceTurns.length<earlyTurns||faceTurns.length<10)return null;
  let paused=0;
  for(let i=1;i<moves.length;i++){
    const gap=moves[i]!.startMs-moves[i-1]!.endMs;
    if(gap>=PAUSE_MS)paused+=gap;
  }
  const span=moves.at(-1)!.endMs-moves[0]!.startMs;
  const turningTps=faceTurns.length*1000/(span-paused);
  if(span<=0||!Number.isFinite(turningTps)||turningTps<=0||turningTps>25)return null;
  return {earlyTurns,pauseShare:paused/span,turningTps};
}
const median=(xs:number[])=>{
  const s=[...xs].sort((a,b)=>a-b),mid=Math.floor(s.length/2);
  return (s[mid]!+s[Math.floor((s.length-1)/2)]!)/2;
};
function midrank(xs:readonly number[],v:number,sign:number,tolerance:number):number{
  let rank=0;
  for(const x of xs){const change=(v-x)*sign;rank+=Math.abs(change)<=tolerance?.5:change>0?1:0;}
  return rank/xs.length;
}
export function rankSolve(metrics:GradeMetrics,baseline:readonly GradeMetrics[],approximate=false):SolveGrade|null{
  const comparable=baseline.slice(0,GRADE_LIMIT);
  if(comparable.length<GRADE_MIN)return null;
  const turns=comparable.map(x=>x.earlyTurns),pauses=comparable.map(x=>x.pauseShare),tps=comparable.map(x=>x.turningTps);
  const p=.40*midrank(turns,metrics.earlyTurns,-1,0)+.30*midrank(pauses,metrics.pauseShare,-1,.005)
    +.30*midrank(tps,metrics.turningTps,1,.05);
  const tier:GradeTier=p>=.90?'S':p>=.70?'A':p>=.40?'B':'C';
  return {tier,sampleSize:comparable.length,metrics,median:{earlyTurns:median(turns),pauseShare:median(pauses),turningTps:median(tps)},approximate};
}
export function measureGradeSolve(solve:Solve):GradeMetrics|null {
  if(!canGradeSolve(solve)||!solve.reconstruction)return null;
  try {
    const record=toSolveRecord({...solve,reconstruction:solve.reconstruction});
    return gradeMetrics(record,analyse(record));
  } catch { return null; }
}
export function gradePersonalSolve(solve:Solve,history:readonly Solve[]):GradeResult{
  const now=measureGradeSolve(solve);
  if(!now)return {grade:null,eligible:false,sampleSize:0};
  const source=solve.reconstruction!.source;
  const ordered=history.filter(h=>h.id!==solve.id&&h.finishedAt<solve.finishedAt&&h.reconstruction?.source===source)
    .sort((a,b)=>b.finishedAt-a.finishedAt);
  const historyMetrics:GradeMetrics[]=[];
  const seen=new Set<string>();
  for(const row of ordered){
    if(seen.has(row.id))continue;
    seen.add(row.id);
    const q=measureGradeSolve(row);
    if(q)historyMetrics.push(q);
    if(historyMetrics.length>=GRADE_LIMIT)break;
  }
  return {grade:rankSolve(now,historyMetrics,source==='video'),eligible:true,sampleSize:historyMetrics.length};
}
export function gradeReasons(g:SolveGrade):[string,string,string]{
  const {metrics:m,median:b}=g;
  return [
    `Cross + F2L: ${m.earlyTurns} vs ${Number(b.earlyTurns.toFixed(1))} turns`,
    `Paused: ${Math.round(100*m.pauseShare)}% vs ${Math.round(100*b.pauseShare)}%`,
    `Turning: ${m.turningTps.toFixed(1)} vs ${b.turningTps.toFixed(1)} TPS`,
  ];
}
