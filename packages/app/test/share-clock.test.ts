import { describe, expect, it } from 'vitest';
import { buildTimeline, frameAt, timerToVideo, videoToTimer } from '../src/share/clock.js';
import { normaliseVideoExport } from '../src/share/options.js';
const markers = { inspectionStartMs: 200, startMs: 10000, stopMs: 24000, durationMs: 26000 };
describe('export clock', () => {
  it('converts clocks exactly once and round trips negative inspection times', () => {
    for (const t of [-10000, -200, 0, 100, 14000]) expect(videoToTimer(timerToVideo(t, markers), markers)).toBe(t);
  });
  it('cuts at pickup minus one second, clamps source end and holds the last output frame', () => {
    const t = buildTimeline(markers, normaliseVideoExport(), 30, 10400);
    expect(t.startMs).toBe(9400); expect(t.endMs).toBe(25000);
    expect(frameAt(t, 0).videoMs).toBe(9400);
    expect(frameAt(t, t.clipFrames).endCard).toBe(true);
    expect(frameAt(t, t.totalFrames - 1).videoMs).toBe(frameAt(t, t.clipFrames - 1).videoMs);
    expect(t.totalFrames - t.clipFrames).toBe(90);
  });
  it('handles whole inspection, no inspection, short tail and no end card', () => {
    expect(buildTimeline(markers, { ...normaliseVideoExport(), startAt: 'inspection' }, 60).startMs).toBe(200);
    const t = buildTimeline({ ...markers, inspectionStartMs: null, startMs: 300, durationMs: 24300 }, { ...normaliseVideoExport(), endCard: false }, 30);
    expect(t.startMs).toBe(0); expect(t.endMs).toBe(24300); expect(t.totalFrames).toBe(t.clipFrames);
  });
  it('validates persisted options without carrying arbitrary fields', () => {
    expect(normaliseVideoExport({ opacity: 9, startAt: 'bad', cube: 'yes', logo: false })).toMatchObject({ opacity: .95, startAt: 'pickup', endCard: true, cube: true, logo: false });
    expect(normaliseVideoExport({ opacity: NaN }).opacity).toBe(.6);
  });
  it('remembers source audio and opt-in cube tracking with a bounded zoom',()=>{
    expect(normaliseVideoExport()).toMatchObject({audio:true,followCube:false,followZoom:1.5});
    expect(normaliseVideoExport({audio:false,followCube:true,followZoom:9})).toMatchObject({audio:false,followCube:true,followZoom:2.8});
    expect(normaliseVideoExport({followZoom:0})).toMatchObject({followZoom:1});
  });
});
it('accepts stored pickup events on the video clock without converting them twice', async () => {
  const { pickupVideoMs }=await import('../src/share/clock.js');
  expect(pickupVideoMs({events:{pickupMs:9700}})).toBe(9700);
  expect(pickupVideoMs({})).toBeUndefined();
  expect(pickupVideoMs({events:{pickupMs:NaN}})).toBeUndefined();
});
it('replays the timed solve at 0.4× only in Shorts mode and freezes its last frame for the card',()=>{
  const options=normaliseVideoExport({format:'shorts'});
  const t=buildTimeline(markers,options,30);
  expect(t.normalFrames).toBe(480);
  expect(t.replayStartMs).toBe(9850);expect(t.replayEndMs).toBe(24200);
  expect(frameAt(t,t.normalFrames)).toMatchObject({videoMs:9850,outputMs:16000,replay:true,endCard:false});
  expect(frameAt(t,t.normalFrames+30).videoMs).toBe(10250);
  expect(frameAt(t,t.clipFrames-1).videoMs).toBeLessThan(t.replayEndMs);
  expect(frameAt(t,t.clipFrames).videoMs).toBe(frameAt(t,t.clipFrames-1).videoMs);
  expect(frameAt(t,t.clipFrames)).toMatchObject({replay:false,endCard:true});
  expect(buildTimeline(markers,normaliseVideoExport({format:'shorts',slowReplay:false}),30).replayFrames).toBe(0);
  expect(buildTimeline(markers,normaliseVideoExport({format:'standard',slowReplay:true}),30).replayFrames).toBe(0);
});
