import type { VideoSample } from 'mediabunny';

type PixelImage = { width: number; height: number; data: Uint8ClampedArray<ArrayBuffer> };
type Sample = Pick<VideoSample, 'visibleRect' | 'displayWidth' | 'displayHeight' |
  'squarePixelWidth' | 'squarePixelHeight' | 'rotation' | 'flip' | 'toVideoFrame' | 'draw'>;

function validateSize(width: number, height: number) {
  if (!Number.isInteger(width) || !Number.isInteger(height) ||
    width < 16 || height < 16 || width * height > 3840 * 2160) {
    throw new Error('Unsupported decoded video size.');
  }
}

function resize(canvas: OffscreenCanvas, width: number, height: number) {
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
}

export class BrowserModelFrameReader {
  private readonly raw = new OffscreenCanvas(1, 1);
  private readonly display = new OffscreenCanvas(1, 1);
  private canvasFallback = false;

  async read(sample: Sample): Promise<PixelImage> {
    const { width, height } = sample.visibleRect;
    validateSize(width, height);
    validateSize(sample.displayWidth, sample.displayHeight);

    if (!this.canvasFallback) {
      const frame = sample.toVideoFrame();
      try {
        const data = new Uint8ClampedArray(width * height * 4);
        // Older WebKit may ignore format and expect native YUV planes.
        let layout: PlaneLayout[] = [];
        try {
          layout = await frame.copyTo(data, {
            format: 'RGBA', layout: [{ offset: 0, stride: width * 4 }],
          });
        } catch (error) {
          if (!(error instanceof TypeError ||
            (error instanceof DOMException && error.name === 'NotSupportedError'))) throw error;
        }
        if (layout.length === 1 && layout[0]?.offset === 0 && layout[0]?.stride === width * 4) {
          return this.transformCopiedPixels(sample, { width, height, data });
        }
      } finally {
        frame.close();
      }
      this.canvasFallback = true;
    }

    const w = sample.displayWidth;
    const h = sample.displayHeight;
    resize(this.display, w, h);
    const ctx = this.display.getContext('2d', { willReadFrequently: true })!;
    ctx.resetTransform();
    ctx.clearRect(0, 0, w, h);
    // Mediabunny draws the visible crop in display coordinates, including
    // aspect ratio, rotation and mirroring. Do not transform it again.
    sample.draw(ctx, 0, 0, w, h);
    return { width: w, height: h, data: ctx.getImageData(0, 0, w, h).data };
  }

  private transformCopiedPixels(sample: Sample, image: PixelImage): PixelImage {
    const { width, height, data } = image;
    const w = sample.displayWidth;
    const h = sample.displayHeight;
    if (!sample.rotation && !sample.flip && width === w && height === h) return image;

    resize(this.raw, width, height);
    this.raw.getContext('2d', { willReadFrequently: true })!
      .putImageData(new ImageData(data, width, height), 0, 0);
    resize(this.display, w, h);
    const ctx = this.display.getContext('2d', { willReadFrequently: true })!;
    ctx.resetTransform();
    ctx.clearRect(0, 0, w, h);
    ctx.translate(w / 2, h / 2);
    if (sample.flip) ctx.scale(-1, 1);
    ctx.rotate(sample.rotation * Math.PI / 180);
    ctx.drawImage(this.raw, -sample.squarePixelWidth / 2, -sample.squarePixelHeight / 2,
      sample.squarePixelWidth, sample.squarePixelHeight);
    return { width: w, height: h, data: ctx.getImageData(0, 0, w, h).data };
  }
}
