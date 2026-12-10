/**
 * F2L pairs named by colour ("green-red") instead of by slot position. The moves (with any rotations)
 * are replayed to the start and end of each pair step, and solved pairs are named from their corner/edge
 * stickers. Comparing piece colours, not rotated slot faces, keeps cube rotations inside a step from making an
 * already solved pair look new. Two pairs finished in one step (a multislot) are both named.
 */
import type { Step } from '@cube/coach';
import type { SolveRecord } from '@cube/contracts';
import { applyMoves } from '@cube/engine';
import { CORNER_FACELETS, EDGE_FACELETS } from '@cube/engine';

const COLOUR: Record<string, string> = { U: 'white', D: 'yellow', F: 'green', B: 'blue', R: 'red', L: 'orange' };

/** Colours in the order they are named: green or blue first, as in "green-red". */
const NAME_ORDER = ['green', 'blue', 'red', 'orange', 'white', 'yellow'];

const solvedCubie = (facelets:string,stickers:readonly number[]) =>
  stickers.every(i=>facelets[i]===facelets[Math.floor(i/9)*9+4]);

/** Names solved F2L pairs by their corner/edge piece colours, never by a rotated slot. */
export function solvedPairNames(facelets:string,crossColour:string):string[] {
  if(!COLOUR[crossColour])return [];
  const pairs=new Set<string>();
  for(const corner of CORNER_FACELETS){
    const cornerColours=corner.map(i=>facelets[i]!);
    if(!cornerColours.includes(crossColour)||!solvedCubie(facelets,corner))continue;
    const sideColours=cornerColours.filter(c=>c!==crossColour).sort();
    if(sideColours.length!==2)continue;
    const matchingEdge=EDGE_FACELETS.some(edge=>{
      const edgeColours=edge.map(i=>facelets[i]!).sort();
      return edgeColours[0]===sideColours[0]&&edgeColours[1]===sideColours[1]&&solvedCubie(facelets,edge);
    });
    if(matchingEdge)pairs.add(sideColours.map(c=>COLOUR[c]!).sort((a,b)=>NAME_ORDER.indexOf(a)-NAME_ORDER.indexOf(b)).join('-'));
  }
  return [...pairs].sort((a,b)=>NAME_ORDER.indexOf(a.split('-')[0]!)-NAME_ORDER.indexOf(b.split('-')[0]!));
}

/** Colour name per step index, for pair steps whose solved slot can be found; others are left out. */
export function pairColourTags(record:SolveRecord,steps:readonly Step[]):Map<number,string>{
  const out = new Map<number, string>();
  const crossColour=steps.find(s=>/^(x*)cross$/.test(s.step))?.caseName;
  if(!crossColour||!COLOUR[crossColour])return out;
  const sorted=[...record.moves].sort((a,b)=>a.endMs-b.endMs||a.startMs-b.startMs);
  const at=(t:number)=>applyMoves(record.startState,sorted.filter(m=>m.endMs<=t).map(m=>m.move));
  steps.forEach((s, i) => {
    if (!/^f2l-\d$|^x+cross$/.test(s.step)) return;
    const had=new Set(solvedPairNames(at(s.startMs),crossColour));
    const made=solvedPairNames(at(s.endMs),crossColour).filter(n=>!had.has(n));
    if (made.length) out.set(i, made.join(' + '));
  });
  return out;
}
