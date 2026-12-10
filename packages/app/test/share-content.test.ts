import { expect, it } from 'vitest';
import { parseAlg, invertAlg, formatAlg } from '@cube/engine';
import { analyse, toSolveRecord, type Step } from '@cube/coach';
import type { SolveRow } from '../src/data/db.js';
import { prepareContent, contentAt, stepIdentity, exportFilename, liveRowsAt, endCardRows } from '../src/share/content.js';
import { DEFAULT_APPEARANCE_CUBE } from '../src/cube/appearance.js';
import { moveText } from '../src/notation.js';
const solution = parseAlg("R U R' U R U2 R' y y'");
const solve: SolveRow = { id: 's', sessionId: 's', scramble: formatAlg(invertAlg(solution)), timeMs: 2000, penalty: 'OK', finishedAt: Date.UTC(2026, 11, 8), reconstruction: { source: 'virtual', moves: solution.map((move, i) => ({ move, startMs: i * 200, endMs: i * 200 + 100, confidence: i === 1 ? .5 : 1 })) } };
it('uses whole-solve analysis, current move and completed turns, with stable rows', () => {
  const p = prepareContent(solve); const a = analyse(toSolveRecord({ ...solve, reconstruction: solve.reconstruction! }));
  const before = contentAt(p, -10); const mid = contentAt(p, 250); const end = contentAt(p, 3000);
  expect(p.reliability).toBe('solved'); expect(before.turns).toBe(0); expect(before.tps).toBe(0);
  expect(mid.turns).toBe(1); expect(mid.tps).toBe(4); expect(mid.currentMove).toBe(1);
  expect(end.turns).toBe(a.moveCount); expect(end.rotations).toBe(a.rotationCount); expect(end.tps).toBe(a.tps);
  expect(before.rows.length).toBe(end.rows.length); expect(end.rows.every(r => r.state === 'done')).toBe(true);
  for (const row of before.rows) if (row.state === 'upcoming') { expect(row.chips).toEqual([]); expect(row.label).not.toMatch(/27|T$/); }
  for (const split of a.splits.filter(s => s.endMs > s.startMs)) {
    const row = contentAt(p, (split.startMs + split.endMs) / 2).rows.find(r => r.step.step === split.step && r.step.startMs === split.startMs)!;
    expect(row.state).toBe('current');
  }
});
it('shows cross, multislot chips and cases only after the step starts; never guesses missing cases', () => {
  const base: Step = { method: 'CFOP', step: 'cross', caseName: 'D', startMs: 0, endMs: 10, recognitionMs: 0, executionMs: 10, moveCount: 1 };
  const palette = DEFAULT_APPEARANCE_CUBE.palette;
  expect(stepIdentity(base, undefined, true, palette).chips).toEqual([palette.D]);
  expect(stepIdentity({ ...base, step: 'f2l-1', caseName: 'FR' }, 'green-red + blue-red', true, palette).chips).toEqual([palette.F, palette.R, palette.B, palette.R]);
  expect(stepIdentity({ ...base, step: 'oll', caseName: 'OLL 27' }, undefined, true, palette).label).toBe('OLL 27');
  expect(stepIdentity({ ...base, step: 'pll', caseName: 'T-perm' }, undefined, true, palette).label).toBe('PLL T');
  expect(stepIdentity(base, undefined, false, palette).chips).toEqual([]);
  expect(stepIdentity({ ...base, caseName: undefined }, 'green-red', true, palette).chips).toEqual([]);
});
it('gates unreliable and absent reconstructions, and names penalties', () => {
  const absent = prepareContent({ ...solve, reconstruction: undefined });
  expect(contentAt(absent, 500, true).showMoves).toBe(false);
  const bad = prepareContent({ ...solve, scramble: 'R' });
  expect(bad.reliability).toBe('unsolved'); expect(contentAt(bad, 500).showMoves).toBe(false); expect(contentAt(bad, 500, true).showMoves).toBe(true);
  expect(exportFilename({ ...solve, timeMs: 14249, penalty: 'DNF' })).toBe('cpTimer-DNF(14.24)-2026-12-08.mp4');
});
it('keeps inspection as an explicit solution row and preserves every step move on the end card',()=>{
  const inspection={move:parseAlg('x2')[0]!,startMs:-1,endMs:-1,confidence:1};
  const solveRotation={move:parseAlg('x2')[0]!,startMs:1,endMs:1,confidence:1};
  const p=prepareContent({...solve,reconstruction:{...solve.reconstruction!,moves:[inspection,solveRotation,...solve.reconstruction!.moves]}});
  expect(p.inspection.map(m=>moveText(m.move,'w'))).toEqual(['x2']);
  const rows=endCardRows(p);
  expect(rows[0]).toMatchObject({label:'Inspection',moves:['x2']});
  expect(rows.slice(1).flatMap(r=>r.moves)).toEqual(p.moves.map(m=>moveText(m.move,'w')));
});
it('shows only the current and immediately following step in the live frame',()=>{
  const p=prepareContent(solve),active=p.analysis!.splits.find(s=>s.endMs>s.startMs)!;
  const live=liveRowsAt(p,active.startMs+1);
  expect(live.rows).toHaveLength(2);
  expect(live.rows.map(r=>r.step.step)).toEqual([active.step,p.analysis!.splits[p.analysis!.splits.indexOf(active)+1]!.step]);
  expect(live.rows[0]!.state).toBe('current');expect(live.rows[1]!.state).toBe('upcoming');
});
it('end card separates step names from case details and keeps AUF notation only under moves',()=>{
  const p=prepareContent(solve);
  const base:Step={method:'CFOP',step:'cross',caseName:'U',startMs:0,endMs:10,recognitionMs:0,executionMs:10,moveCount:1};
  p.analysis!.splits=[
    base,{...base,step:'f2l-1',caseName:'FR'},{...base,step:'oll',caseName:'OLL 37'},
    {...base,step:'pll',caseName:'Y-perm'},{...base,step:'auf',caseName:'U2'},
  ];
  p.groups.length=5;
  p.groups.fill([]);
  p.groups[4]=[5];
  p.tags.set(1,'green-red');
  expect(endCardRows(p)).toMatchObject([
    {label:'Cross',chips:[DEFAULT_APPEARANCE_CUBE.palette.U]},
    {label:'1st pair',chips:[DEFAULT_APPEARANCE_CUBE.palette.F,DEFAULT_APPEARANCE_CUBE.palette.R]},
    {label:'OLL',detail:'37'},{label:'PLL',detail:'Y Perm'},{label:'AUF',detail:undefined,moves:['U2']},
  ]);
});
