/**
 * Minimal CNN inference in plain TypeScript for the face refiner (see train/train_faces.py):
 * 3x3 convolutions (padding 1, stride 1 or 2) with batch norm folded in, ReLU, and dense layers.
 * Tensors are channel-major Float32Arrays (C x H x W), matching PyTorch's flatten order.
 */

export interface ConvLayer { kind: 'conv'; inC: number; outC: number; stride: number; w: Float32Array; b: Float32Array; relu: boolean }
export interface DenseLayer { kind: 'dense'; inN: number; outN: number; w: Float32Array; b: Float32Array; relu: boolean }
export type Layer = ConvLayer | DenseLayer;

export interface Tensor { c: number; h: number; w: number; data: Float32Array }

/**
 * Something that runs a layer stack, like `run` (which it must match to float precision): e.g. the GPU bridge
 * in gpuCnn.node.ts for offline evaluation. Models carry it as an optional `backend`, so the default stays the
 * plain-TypeScript `run` that works in the browser.
 */
export type CnnBackend = (layers: Layer[], input: Tensor) => Float32Array;

export function conv3x3(x: Tensor, l: ConvLayer): Tensor {
  const { inC, outC, stride, w, b } = l;
  const H = Math.floor((x.h - 1) / stride) + 1;
  const W = Math.floor((x.w - 1) / stride) + 1;
  const out = new Float32Array(outC * H * W);
  const xd = x.data, xh = x.h, xw = x.w;
  // Output columns whose taps stay inside the row for kx = 0 and kx = 2 (padding 1).
  const xLo = Math.ceil(1 / stride), xHi = Math.floor((xw - 2) / stride);
  for (let o = 0; o < outC; o++) {
    const ob = o * H * W;
    out.fill(b[o]!, ob, ob + H * W);
    for (let i = 0; i < inC; i++) {
      const wb = (o * inC + i) * 9;
      const ib = i * xh * xw;
      for (let ky = 0; ky < 3; ky++) {
        const k0 = w[wb + ky * 3]!, k1 = w[wb + ky * 3 + 1]!, k2 = w[wb + ky * 3 + 2]!;
        for (let y = 0; y < H; y++) {
          const sy = y * stride + ky - 1;
          if (sy < 0 || sy >= xh) continue;
          const row = ib + sy * xw;
          const orow = ob + y * W;
          // Edges with bounds checks, interior without.
          for (let xx = 0; xx < W; xx++) {
            if (xx === xLo && xLo <= xHi) {
              for (; xx <= xHi; xx++) {
                const sx = row + xx * stride - 1;
                out[orow + xx]! += k0 * xd[sx]! + k1 * xd[sx + 1]! + k2 * xd[sx + 2]!;
              }
              if (xx >= W) break;
            }
            const c = xx * stride;
            let s = k1 * xd[row + c]!;
            if (c - 1 >= 0) s += k0 * xd[row + c - 1]!;
            if (c + 1 < xw) s += k2 * xd[row + c + 1]!;
            out[orow + xx]! += s;
          }
        }
      }
    }
  }
  if (l.relu) for (let j = 0; j < out.length; j++) if (out[j]! < 0) out[j] = 0;
  return { c: outC, h: H, w: W, data: out };
}

export function dense(x: Float32Array, l: DenseLayer): Float32Array {
  const out = new Float32Array(l.outN);
  for (let o = 0; o < l.outN; o++) {
    let s = l.b[o]!;
    const wb = o * l.inN;
    for (let i = 0; i < l.inN; i++) s += l.w[wb + i]! * x[i]!;
    out[o] = l.relu && s < 0 ? 0 : s;
  }
  return out;
}

export function run(layers: Layer[], input: Tensor): Float32Array {
  let t: Tensor | null = input;
  let v: Float32Array | null = null;
  for (const l of layers) {
    if (l.kind === 'conv') t = conv3x3(t!, l);
    else { v = dense(v ?? t!.data, l); t = null; }
  }
  return v ?? t!.data;
}

/** Decode the JSON written by train_faces.py (`export_ts_weights`): float32 arrays as base64. */
export function decodeF32(b64: string): Float32Array {
  const bin = typeof atob === 'function' ? atob(b64) : Buffer.from(b64, 'base64').toString('binary');
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Float32Array(bytes.buffer);
}
