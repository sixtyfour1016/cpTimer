/**
 * Full backups (JSON) and per-session CSV export. Pure converters; the UI
 * turns their output into a download.
 */
import { effectiveMs, formatMs, type Session } from '@cube/timer';
import { findModel, migrateSetup } from '../gear/catalogue.js';
import { readCubes, readLubes, resolveLubes, withLubes } from '../gear/lubes.js';
import type { CubeRow, LubeRow } from '../gear/types.js';
import type { Settings } from './settings.js';

export const BACKUP_FORMAT = 'cube-timer-backup';
export const BACKUP_VERSION = 1;

export interface Backup {
  format: typeof BACKUP_FORMAT;
  version: number;
  exportedAt: number;
  /** Absent in a file that only shares sessions. Holds the wallpaper choice but not the uploaded picture (like solve videos, pictures stay on the device). */
  settings?: Settings;
  sessions: Session[];
  /** The user's cubes; absent in backups made before cubes existed. */
  cubes?: CubeRow[];
  /** The user's lubes; absent in backups made before lubes were their own list. */
  lubes?: LubeRow[];
}

export function toBackup(sessions: Session[], settings: Settings, now: number, cubes?: CubeRow[], lubes?: LubeRow[]): Backup {
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: now,
    settings,
    sessions,
    ...(cubes && cubes.length > 0 && { cubes }),
    ...(lubes && lubes.length > 0 && { lubes }),
  };
}

/** Parses and checks a backup file; throws with a readable message if it is not one. */
export function parseBackup(text: string): Backup {
  const data: unknown = JSON.parse(text);
  if (typeof data !== 'object' || data === null || (data as Backup).format !== BACKUP_FORMAT) {
    throw new Error('not a cube-timer backup');
  }
  const backup = data as Backup;
  if (backup.version > BACKUP_VERSION) throw new Error(`backup version ${backup.version} is newer than this app`);
  if (!Array.isArray(backup.sessions)) throw new Error('backup has no sessions');
  if (backup.cubes !== undefined && !Array.isArray(backup.cubes)) throw new Error('backup cubes are malformed');
  if (backup.lubes !== undefined && !Array.isArray(backup.lubes)) throw new Error('backup lubes are malformed');
  // Older backups name their lubes: tie them to lube rows (made here, with stable ids) so cubes and solves share them.
  const rows = (backup.lubes ?? []).filter((l) => l && typeof l.id === 'string' && typeof l.name === 'string');
  if (backup.cubes) {
    const read = readCubes(backup.cubes, rows, backup.exportedAt);
    backup.cubes = read.cubes;
    rows.push(...read.created);
  }
  if (rows.length > 0) backup.lubes = rows;
  const modelOfCube = new Map(backup.cubes?.map((c) => [c.id, c.modelId ? findModel(c.modelId) : undefined]));
  for (const session of backup.sessions) {
    for (const solve of session.solves ?? []) {
      if (solve.cubeSetup) {
        const model = solve.cubeId === undefined ? undefined : modelOfCube.get(solve.cubeId);
        const lubes = resolveLubes(readLubes(solve.cubeSetup), rows, false, backup.exportedAt).lubes;
        solve.cubeSetup = withLubes(migrateSetup(solve.cubeSetup, model), lubes);
      }
    }
  }
  return backup;
}

const csvCell = (v: string) => (/[",\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v);

/** One row per solve: number, time, penalty, effective time, scramble, date, comment. */
export function sessionToCsv(session: Session): string {
  const header = ['No.', 'Time', 'Penalty', 'Result', 'Scramble', 'Date', 'Comment'];
  const rows = session.solves.map((s, i) => [
    String(i + 1),
    formatMs(s.timeMs, { decimals: 3 }),
    s.penalty,
    formatMs(effectiveMs(s), { decimals: 3 }),
    s.scramble,
    new Date(s.finishedAt).toISOString(),
    s.comment ?? '',
  ]);
  return [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\n') + '\n';
}

/** Starts a browser download of text content. */
export function download(filename: string, content: string, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const pickFile = (accept: string): Promise<File | null> =>
  new Promise((resolve) => {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept });
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.click();
  });
