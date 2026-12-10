import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BrowserModelFrameReader } from '../src/camera/browser-model-frame-reader.js';

const pixels = new Uint8ClampedArray(32 * 16 * 4).fill(77);
const ctx = {
  resetTransform: vi.fn(), clearRect: vi.fn(),
  translate: vi.fn(), scale: vi.fn(), rotate: vi.fn(), drawImage: vi.fn(),
  getImageData: vi.fn(() => ({ data: pixels })),
};
function makeSample(copyTo = vi.fn(async (out: Uint8ClampedArray) => {
  out.fill(42);
  return [{ offset: 0, stride: 128 }];
})) {
  const close = vi.fn();
  const toVideoFrame = vi.fn(() => ({ copyTo, close }));
  const draw = vi.fn();
  return {
    sample: {
      visibleRect: { x: 0, y: 0, width: 32, height: 16 },
      displayWidth: 32, displayHeight: 16, squarePixelWidth: 32, squarePixelHeight: 16,
      rotation: 0, flip: false, toVideoFrame, draw,
    } as unknown as Parameters<BrowserModelFrameReader['read']>[0],
    copyTo, close, toVideoFrame, draw,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('OffscreenCanvas', class {
    constructor(public width: number, public height: number) {}
    getContext() { return ctx; }
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('browser model frame reader', () => {
  it('keeps the direct RGBA path and original bytes', async () => {
    const { sample, copyTo, close, draw } = makeSample();
    const image = await new BrowserModelFrameReader().read(sample);
    expect(copyTo).toHaveBeenCalledWith(expect.any(Uint8ClampedArray), {
      format: 'RGBA', layout: [{ offset: 0, stride: 128 }],
    });
    expect(Array.from(image.data.slice(0, 4))).toEqual([42, 42, 42, 42]);
    expect(draw).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledOnce();
  });

  it('falls back on a WebKit plane mismatch and keeps using canvas for this video', async () => {
    const { sample, close, draw, toVideoFrame } = makeSample(
      vi.fn(async () => { throw new TypeError('layout size is invalid'); }),
    );
    const rotated = { ...sample, rotation: 90 as const, flip: true, displayWidth: 16, displayHeight: 32 };
    const reader = new BrowserModelFrameReader();
    expect(await reader.read(rotated)).toEqual({ width: 16, height: 32, data: pixels });
    const next = makeSample();
    await reader.read(next.sample);
    expect(draw).toHaveBeenCalledWith(ctx, 0, 0, 16, 32);
    expect(ctx.rotate).not.toHaveBeenCalled();
    expect(ctx.scale).not.toHaveBeenCalled();
    expect(toVideoFrame).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
    expect(next.toVideoFrame).not.toHaveBeenCalled();
    expect(next.draw).toHaveBeenCalledOnce();
  });

  it('does not mistake native pixel data for RGBA when conversion is ignored', async () => {
    const { sample, draw, close } = makeSample(
      vi.fn(async () => [{ offset: 0, stride: 32 }, { offset: 512, stride: 32 }]),
    );
    expect((await new BrowserModelFrameReader().read(sample)).data).toBe(pixels);
    expect(draw).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
  });

  it('does not hide an unrelated frame-read failure and still closes the frame', async () => {
    const { sample, draw, close } = makeSample(
      vi.fn(async () => { throw new DOMException('Closed frame', 'InvalidStateError'); }),
    );
    await expect(new BrowserModelFrameReader().read(sample)).rejects.toThrow('Closed frame');
    expect(draw).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledOnce();
  });
});
