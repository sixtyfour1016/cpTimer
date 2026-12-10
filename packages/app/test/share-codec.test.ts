import { expect, it, vi } from 'vitest';
import { chooseCodec } from '../src/share/codec.js';
it('probes required AVC then High 4.2 for 60fps, explicitly selects the full codec', async () => {
  const probe = vi.fn(async () => ({ supported: true }));
  expect((await chooseCodec(1920,1080,60,probe)).fullCodecString).toBe('avc1.64002a');
  expect(probe.mock.calls.map(c => (c as unknown as [VideoEncoderConfig])[0].codec)).toEqual(['avc1.640028','avc1.64002a']);
});
it('falls back to supported VP9 in MP4 and fails when neither encoder exists', async () => {
  expect((await chooseCodec(1080,1920,30,async c => ({ supported: c.codec.startsWith('vp09') }))).codec).toBe('vp9');
  await expect(chooseCodec(1080,1920,30,async () => ({ supported: false }))).rejects.toThrow(/encoder/i);
});
