import { expect,it } from 'vitest';
import { toSolveRecord, type Step } from '@cube/coach';
import { applyMoves, parseAlg } from '@cube/engine';
import type { TimedMove } from '@cube/contracts';
import { SOLVED_FACELETS } from '@cube/contracts';
import { pairColourTags, solvedPairNames } from '../src/components/pair-colours.js';

// Small, private-free excerpt of the supplied solve: its inspection x2 moves
// the white cross off the D layer; an in-solve x' then moves it again.
const scramble="U2 B U B2 F2 L2 B2 D' B2 U F2 D2 R2 D F D R U2 L2 B' L";
const raw:Array<[string,number,number]>=[
 ['x2',-1,-1],["L'",512,592],["F'",679,759],['R',913,993],['D',1379,1459],['L',1646,1726],['U',1946,2026],["L'",2146,2226],["x'",2226,2226],['F',2214,2294],['L',2313,2393],['x',2464,2464],['U2',3180,3260],["R'",3281,3361],['U2',3450,3530],['R',3548,3628],["U'",3681,3761],["y'",4022,4022],["R'",4148,4228],['U',4215,4295],['R',4315,4395],
];
const moves:TimedMove[]=raw.map(([alg,startMs,endMs])=>({move:parseAlg(alg)[0]!,startMs,endMs,confidence:.9}));
it('finds the side-colour pair from its corner and edge stickers, not the rotated slot faces',()=>{
 const after=applyMoves(SOLVED_FACELETS,[...parseAlg(scramble),...moves.filter(m=>m.endMs<=2393).map(m=>m.move)]);
 expect(solvedPairNames(after,'U')).toEqual(['blue-orange']);
});
const steps:Step[]=[
 {method:'CFOP',step:'cross',caseName:'U',startMs:0,endMs:1726,recognitionMs:0,executionMs:1726,moveCount:5},
 {method:'CFOP',step:'f2l-1',caseName:'FL',slots:['FL'],pairNumbers:[1],startMs:1726,endMs:2393,recognitionMs:0,executionMs:667,moveCount:4},
 {method:'CFOP',step:'f2l-2',caseName:'BR',slots:['BR'],pairNumbers:[2],startMs:2393,endMs:4395,recognitionMs:0,executionMs:2002,moveCount:8},
];
it('names an F2L pair by its pieces, invariant under inspection and in-solve cube rotations',()=>{
 const record=toSolveRecord({id:'pair-rotation',scramble,timeMs:4395,penalty:'OK',finishedAt:0,reconstruction:{source:'video',moves}});
 const tags=pairColourTags(record,steps);
 expect(tags.get(1)).toBe('blue-orange');
 expect(tags.get(2)).toBe('blue-red');
});
