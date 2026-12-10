import { expect,it } from 'vitest';
import { parseAlg } from '@cube/engine';
import { buildTimeline } from '../src/share/clock.js';
import { normaliseVideoExport } from '../src/share/options.js';
import { shortsCueEvents } from '../src/share/shortsAudio.js';
it('maps turn and stop sounds onto both output passes without treating regrips as turns',()=>{
  const marks={inspectionStartMs:null,startMs:1000,stopMs:2000,durationMs:2600};
  const t=buildTimeline(marks,normaliseVideoExport({format:'shorts'}),30);
  const [r,x,u]=parseAlg('R x U');
  const moves=[{move:r!,startMs:0,endMs:200,confidence:1},{move:x!,startMs:200,endMs:300,confidence:1},{move:u!,startMs:400,endMs:600,confidence:1}];
  const events=shortsCueEvents(t,marks,moves,2,false,true);
  expect(events.map(e=>[e.kind,e.variant])).toEqual([['turn',0],['turn',1],['stop',0],['turn',0],['turn',1],['stop',0]]);
  expect(events[0]!.seconds).toBeCloseTo(1.1);expect(events[2]!.seconds).toBeCloseTo(2);
  expect(events[3]!.seconds).toBeCloseTo(2.6+.25/.4);
  expect(events[5]!.seconds).toBeCloseTo(2.6+1.15/.4);
  expect(shortsCueEvents(t,marks,moves,2,true,true)).toEqual(events.slice(3));
});
