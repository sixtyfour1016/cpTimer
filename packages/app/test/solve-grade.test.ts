import {describe,expect,it} from 'vitest';
import {parseAlg} from '@cube/engine';
import type {Solve} from '@cube/timer';
import {gradePersonalSolve,measureGradeSolve,rankSolve,gradeReasons,type GradeMetrics} from '../src/components/solve-grade.js';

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
  const mid={earlyTurns:30,pauseShare:.11,turningTps:4};
  it('uses S/A/B/C, handles ties without inflation, and requires at least 12 references',()=>{
    expect(rankSolve(mid,base(11,mid))).toBeNull();
    expect(rankSolve(mid,base(12,mid))?.tier).toBe('B');
    expect(rankSolve({earlyTurns:24,pauseShare:.02,turningTps:7},base(12,mid))?.tier).toBe('S');
    expect(rankSolve({earlyTurns:31,pauseShare:.40,turningTps:2},base(12,mid))?.tier).toBe('C');
    expect(rankSolve({earlyTurns:28,pauseShare:.06,turningTps:4},base(12,mid))?.tier).toBe('A');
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
  it('suppresses missing, unsolved, collapsed timing and archived reconstructions',()=>{
    const s=fixture('q',2);
    expect(measureGradeSolve({...s,reconstruction:undefined}) ).toBeNull();
    expect(measureGradeSolve({...s,penalty:'+2'})).toBeNull();
    expect(measureGradeSolve({...s,reconstruction:{...s.reconstruction!,moves:s.reconstruction!.moves.slice(0,-2)}})).toBeNull();
    expect(measureGradeSolve({...s,reconstruction:{...s.reconstruction!,moves:s.reconstruction!.moves.map(m=>({...m,startMs:0,endMs:0}))}})).toBeNull();
    expect(measureGradeSolve({...s,reconstruction:{...s.reconstruction!,source:'archive'}})).toBeNull();
  });
});
