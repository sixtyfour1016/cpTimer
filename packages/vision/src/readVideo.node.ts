/** Node-only: decode a video into RawFrames with ffmpeg (must be on PATH). */
import { spawn, spawnSync } from 'node:child_process';
import type { RawFrame } from '@cube/contracts';

export interface VideoInfo { width: number; height: number; fps: number; codec: string }

export function probeVideo(path: string): VideoInfo {
  const r = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,r_frame_rate,codec_name', '-of', 'json', path], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`ffprobe failed on ${path}: ${r.stderr}`);
  const s = JSON.parse(r.stdout).streams?.[0];
  if (!s) throw new Error(`no video stream in ${path}`);
  const [num, den] = String(s.r_frame_rate).split('/').map(Number);
  return { width: s.width, height: s.height, fps: den ? num! / den : num!, codec: String(s.codec_name) };
}

const cuvid = new Map<string, boolean>();
/** Whether ffmpeg's CUVID decoder works for this codec (checked once per codec by decoding one frame of `path`). */
function hasCuvid(codec: string, path: string): boolean {
  if (!cuvid.has(codec)) {
    const d = spawnSync('ffmpeg', ['-v', 'error', '-c:v', `${codec}_cuvid`, '-i', path, '-frames:v', '1', '-f', 'null', '-']);
    cuvid.set(codec, d.status === 0);
  }
  return cuvid.get(codec)!;
}

export interface VideoFrame { frame: RawFrame; index: number; tMs: number }

/**
 * Stream frames in order. `scale` resizes on decode (e.g. to 640x480);
 * frames are yielded as soon as each one is complete.
 */
export async function* readVideo(
  path: string,
  opts: { width?: number; height?: number; crop?: [number, number, number, number]; startSec?: number; endSec?: number } = {},
): AsyncGenerator<VideoFrame> {
  const info = probeVideo(path);
  const [cw, ch] = opts.crop ? [opts.crop[2], opts.crop[3]] : [info.width, info.height];
  const width = opts.width ?? cw;
  const height = opts.height ?? ch;
  const args = ['-v', 'error'];
  // GPU decoding (NVDEC) when ffmpeg has a CUVID decoder for the codec and CUBE_FFMPEG_CPU is not set: crop and
  // resize happen on the GPU too, so the CPU only converts the small frames to RGBA (5 s of 1080x1920 H.264 at
  // 120 fps: 0.5 s CPU instead of 10.8 s).
  const gpu = !process.env.CUBE_FFMPEG_CPU && ['h264', 'hevc', 'av1'].includes(info.codec) && hasCuvid(info.codec, path);
  if (gpu) {
    args.push('-c:v', `${info.codec}_cuvid`);
    if (opts.crop) args.push('-crop', `${opts.crop[1]}x${info.height - opts.crop[1] - opts.crop[3]}x${opts.crop[0]}x${info.width - opts.crop[0] - opts.crop[2]}`);
    if (width !== cw || height !== ch) args.push('-resize', `${width}x${height}`);
  }
  if (opts.startSec) args.push('-ss', String(opts.startSec));
  args.push('-i', path);
  if (opts.endSec !== undefined) args.push('-t', String(opts.endSec - (opts.startSec ?? 0)));
  const filters: string[] = [];
  if (!gpu && opts.crop) filters.push(`crop=${opts.crop[2]}:${opts.crop[3]}:${opts.crop[0]}:${opts.crop[1]}`);
  if (!gpu && (width !== cw || height !== ch)) filters.push(`scale=${width}:${height}`);
  if (filters.length) args.push('-vf', filters.join(','));
  args.push('-f', 'rawvideo', '-pix_fmt', 'rgba', '-');
  const proc = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = '';
  proc.stderr.on('data', (d) => (stderr += d));
  const frameBytes = width * height * 4;
  let buf: Buffer = Buffer.alloc(0);
  let index = 0;
  for await (const chunk of proc.stdout) {
    buf = buf.length ? Buffer.concat([buf, chunk as Buffer]) : (chunk as Buffer);
    while (buf.length >= frameBytes) {
      const data = new Uint8ClampedArray(frameBytes);
      data.set(buf.subarray(0, frameBytes));
      buf = buf.subarray(frameBytes);
      yield { frame: { width, height, data }, index, tMs: (opts.startSec ?? 0) * 1000 + (index * 1000) / info.fps };
      index++;
    }
  }
  const code: number = await new Promise((res) => (proc.exitCode !== null ? res(proc.exitCode) : proc.on('close', res)));
  if (code !== 0) throw new Error(`ffmpeg exited with ${code}: ${stderr}`);
}
