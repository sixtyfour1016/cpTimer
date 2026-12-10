/**
 * Node-only: run the refiner and detector CNNs (cnn.ts layer stacks) on a GPU, for offline evaluation.
 *
 * The observation code calls the network synchronously, once per face candidate, so the bridge is
 * synchronous too: a PyTorch server (train/cnn_server.py) is spawned with two named pipes, and each call
 * writes a request and blocks reading the reply (blocking FIFO file descriptors, no event loop involved).
 * Layer stacks are sent once and then referred to by id. The server runs float32 with TF32 off, so the
 * outputs match `run` to float rounding; observations are not bit-identical, so cache them separately.
 *
 * Plain-TypeScript `run` stays the default (and the browser path); pass `createGpuCnn().run` as a model's
 * `backend` to use this.
 */
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { closeSync, mkdtempSync, openSync, readSync, rmSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CnnBackend, Layer, Tensor } from './cnn.js';

export interface GpuCnn { run: CnnBackend; close(): void }

export function createGpuCnn(opts: { python: string; server: string; device?: string }): GpuCnn {
  const dir = mkdtempSync(join(tmpdir(), 'cnn-gpu-'));
  const reqPath = join(dir, 'req'), resPath = join(dir, 'res');
  execFileSync('mkfifo', [reqPath, resPath]);
  const child: ChildProcess = spawn(opts.python, [opts.server, reqPath, resPath, opts.device ?? 'cuda'], { stdio: ['ignore', 'inherit', 'inherit'] });
  // Opening a FIFO blocks until the other end opens it: the server opens req for reading, then res for writing.
  const req = openSync(reqPath, 'w');
  const res = openSync(resPath, 'r');
  const ids = new WeakMap<Layer[], number>();
  let next = 0;

  const send = (b: Buffer) => { let o = 0; while (o < b.length) o += writeSync(req, b, o, b.length - o); };
  const recv = (n: number): Buffer => {
    const b = Buffer.alloc(n);
    let o = 0;
    while (o < n) {
      const k = readSync(res, b, o, n - o, null);
      if (k === 0) throw new Error('cnn_server closed the pipe (see its stderr)');
      o += k;
    }
    return b;
  };
  const f32 = (a: Float32Array) => Buffer.from(a.buffer, a.byteOffset, a.byteLength);

  function register(layers: Layer[]): number {
    const id = next++;
    const parts: Buffer[] = [Buffer.from(new Int32Array([1, id, layers.length]).buffer)];
    for (const l of layers) {
      const head = l.kind === 'conv' ? [0, l.inC, l.outC, l.stride, l.relu ? 1 : 0] : [1, l.inN, l.outN, 1, l.relu ? 1 : 0];
      parts.push(Buffer.from(new Int32Array(head).buffer), f32(l.w), f32(l.b));
    }
    send(Buffer.concat(parts));
    if (recv(4).readInt32LE(0) !== id) throw new Error('cnn_server: bad register reply');
    ids.set(layers, id);
    return id;
  }

  const run: CnnBackend = (layers: Layer[], input: Tensor) => {
    const id = ids.get(layers) ?? register(layers);
    send(Buffer.concat([Buffer.from(new Int32Array([2, id, input.c, input.h, input.w]).buffer), f32(input.data)]));
    const n = recv(4).readInt32LE(0);
    const out = recv(4 * n);
    return new Float32Array(out.buffer, out.byteOffset, n).slice();
  };

  return {
    run,
    close() {
      try { send(Buffer.from(new Int32Array([0, 0]).buffer)); } catch { /* already gone */ }
      closeSync(req); closeSync(res); child.kill(); rmSync(dir, { recursive: true, force: true });
    },
  };
}
