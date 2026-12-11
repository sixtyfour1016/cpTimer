import {describe,expect,it} from 'vitest';
import {parseAlg} from '@cube/engine';
import {type Solve, effectiveMs} from '@cube/timer';
import {gradePersonalSolve,gradeSessionSolves,measureGradeSolve,rankSolve,gradeReasons,type GradeMetrics} from '../src/components/solve-grade.js';

// A completed solve with a real last layer; only the timestamps are synthetic.
const scramble="U B2 D L2 B2 F2 U' B2 F2 R2 F' D' R' B2 R' B' U F' L2 B U'";
const turns="y' U' R U2 L D' L U' R' U R2 U R' U L U L' y' U R' U' R F' U' F U' R U R' U R U2 R' U' D' R U R' U' D R2 U' R U' R' U R' U R2 U2";
const fixture=(id:string,finishedAt:number,gap=250,pause=0):Solve=>{
  const moves=parseAlg(turns).map((move,i)=>{
    const start=(i-1)*gap+(i>10?pause:0);
    return {move,startMs:start,endMs:start+(i===0?0:80),confidence:1};
  });
  return {id,scramble,finishedAt,timeMs:moves.at(-1)!.endMs+100,penalty:'OK',reconstruction:{source:'virtual',moves}};
};
describe('personal solve grade',()=>{
  const base=(n:number,m:GradeMetrics)=>Array.from({length:n},()=>m);
  const mid={earlyTurns:30,pauseShare:.11,turningTps:4,timeMs:10000};
  it('uses S/A/B/C, handles ties without inflation, and requires at least 12 references',()=>{
    expect(rankSolve(mid,base(11,mid))).toBeNull();
    expect(rankSolve(mid,base(12,mid))?.tier).toBe('B');
    expect(rankSolve({earlyTurns:24,pauseShare:.02,turningTps:7,timeMs:9000},base(12,mid))?.tier).toBe('S');
    expect(rankSolve({earlyTurns:31,pauseShare:.40,turningTps:2,timeMs:11000},base(12,mid))?.tier).toBe('C');
    expect(rankSolve({earlyTurns:28,pauseShare:.06,turningTps:4,timeMs:10000},base(12,mid))?.tier).toBe('A');
    expect(rankSolve(mid,base(55,mid))?.sampleSize).toBe(50);
  });
  it('scores earlier comparable solved replays, excluding same/current/future/archives and practice',()=>{
    const now=fixture('now',100,210,0);
    expect(measureGradeSolve(now)).toMatchObject({earlyTurns:23,pauseShare:0});
    const old=Array.from({length:12},(_,i)=>fixture(`old-${i}`,i+1,275,620));
    const a=gradePersonalSolve(now,[...old,old[0]!,now,fixture('later',101),
      {...fixture('equal',100)}, {...fixture('drill',8),scrambleType:'pll'},
      {...fixture('bad',9),penalty:'DNF'},
      {...fixture('archive',10),reconstruction:{...old[0]!.reconstruction!,source:'archive'}},
      {...fixture('video',11),reconstruction:{...old[0]!.reconstruction!,source:'video'}}]);
    expect(a.grade?.tier).toBe('A');
    expect(a.sampleSize).toBe(12);
    expect(gradeReasons(a.grade!)).toHaveLength(3);
  });
  it('keeps penalty solves rankable, applies +2 only to the time component, and scores DNF at C',()=>{
    const old=Array.from({length:12},(_,i)=>fixture(`old-${i}`,i+1));
    const raw=fixture('current',20);
    const ok=gradePersonalSolve(raw,old);
    const plus2=gradePersonalSolve({...raw,penalty:'+2'},old);
    const dnf=gradePersonalSolve({...raw,penalty:'DNF'},old);
    const restored=gradePersonalSolve({...raw,penalty:'OK'},old);
    expect(ok.grade?.tier).toBe('B');
    expect(plus2.grade?.tier).toBe('C');
    expect(dnf.grade?.tier).toBe('C');
    expect(restored.grade?.tier).toBe(ok.grade?.tier);
    expect(plus2.status).toBe('ranked');
    expect(dnf.status).toBe('ranked');
    expect(measureGradeSolve({...raw,penalty:'+2'})).toMatchObject({
      earlyTurns:measureGradeSolve(raw)?.earlyTurns,
      pauseShare:measureGradeSolve(raw)?.pauseShare,
      turningTps:measureGradeSolve(raw)?.turningTps,
      timeMs:raw.timeMs+2000,
    });
    expect(raw.timeMs).toBe(fixture('unchanged',20).timeMs);
    expect(effectiveMs(raw)).toBe(raw.timeMs);
    expect(effectiveMs({...raw,penalty:'+2'})).toBe(raw.timeMs+2000);
    expect(effectiveMs({...raw,penalty:'DNF'})).toBe(Infinity);
  });
  it('uses the same current rank for a session and never promotes penalty attempts into its baseline',()=>{
    const old=Array.from({length:12},(_,i)=>fixture(`old-${i}`,i+1));
    const target=fixture('target',20);
    const penalizedReference={...fixture('penalized-ref',19),penalty:'+2' as const};
    const ranks=gradeSessionSolves([...old,penalizedReference,target]);
    expect(ranks.get(target.id)?.grade?.tier).toBe(gradePersonalSolve(target,[...old,penalizedReference]).grade?.tier);
    expect(ranks.get(target.id)?.sampleSize).toBe(12);
    expect(ranks.get('penalized-ref')?.grade?.tier).toBe('C');
    const selected=gradeSessionSolves([...old,penalizedReference,target],new Set([target.id]));
    expect([...selected.keys()]).toEqual([target.id]);
    expect(selected.get(target.id)?.grade?.tier).toBe(ranks.get(target.id)?.grade?.tier);
  });
  it('reports missing, unverified, and reconstructed-but-unrankable states distinctly',()=>{
    const old=Array.from({length:11},(_,i)=>fixture(`old-${i}`,i+1));
    const raw=fixture('current',20);
    expect(gradePersonalSolve({...raw,reconstruction:undefined},old).status).toBe('unreconstructed');
    expect(gradePersonalSolve({...raw,reconstruction:{...raw.reconstruction!,source:'archive'}},old).status).toBe('unverified');
    expect(gradePersonalSolve({...raw,scrambleType:'pll'},old)).toMatchObject({grade:null,status:'ineligible'});
    expect(gradePersonalSolve(raw,old).status).toBe('rank-unavailable');
  });
  it('suppresses missing, unsolved, collapsed timing and archived reconstructions',()=>{
    const s=fixture('q',2);
    expect(measureGradeSolve({...s,reconstruction:undefined}) ).toBeNull();
    expect(measureGradeSolve({...s,penalty:'+2'})).toMatchObject({timeMs:s.timeMs+2000});
    expect(measureGradeSolve({...s,reconstruction:{...s.reconstruction!,moves:s.reconstruction!.moves.slice(0,-2)}})).toBeNull();
    expect(measureGradeSolve({...s,reconstruction:{...s.reconstruction!,moves:s.reconstruction!.moves.map(m=>({...m,startMs:0,endMs:0}))}})).toBeNull();
    expect(measureGradeSolve({...s,reconstruction:{...s.reconstruction!,source:'archive'}})).toBeNull();
  });
});
