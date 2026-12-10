import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readVideo } from '../src/readVideo.node.js';

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;

describe.skipIf(!hasFfmpeg)('readVideo', () => {
  it('decodes every frame of a video into RGBA RawFrames', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'vision-'));
    try {
      const path = join(dir, 'test.mkv');
      // 10 frames of a lossless test pattern.
      const r = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=64x48:rate=10:duration=1', '-c:v', 'ffv1', path]);
      expect(r.status).toBe(0);
      const frames = [];
      for await (const f of readVideo(path)) frames.push(f);
      expect(frames).toHaveLength(10);
      expect(frames[0]!.frame.width).toBe(64);
      expect(frames[0]!.frame.data.length).toBe(64 * 48 * 4);
      expect(frames[3]!.tMs).toBeCloseTo(300);
      expect(frames[0]!.frame.data[3]).toBe(255);
      const scaled = [];
      for await (const f of readVideo(path, { width: 32, height: 24 })) scaled.push(f);
      expect(scaled[0]!.frame.width).toBe(32);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
