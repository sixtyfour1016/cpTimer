/**
 * Local-first storage in IndexedDB (Dexie).
 *
 * Solves are stored one row each, keyed by session and finish time, so a
 * session with 100 000 solves loads by index and a single edit writes one row.
 */
import Dexie, { type Table } from 'dexie';
import type { TimedMove } from '@cube/contracts';
import type { EventId, Session, Solve } from '@cube/timer';
import type { CaseRecord, SheetEntry } from '@cube/trainer';
import type { VideoMarkers } from '../camera/recording.js';
import type { FinishPenaltyFields } from '../camera/finish-penalty.js';
import type { Orientation, PoseSample } from '../cube3d/pov.js';
import type { CanonicalVideoPath } from '../camera/canonical-pov.js';
import type { CubeRow, LubeRow } from '../gear/types.js';
import { withDefaults, type Settings } from './settings.js';

export type SessionRow = Omit<Session, 'solves'>;
export type SolveRow = Solve & FinishPenaltyFields & {
  sessionId: string;
  /** Fixed centre colours → the solver's view at timer start. */
  cuberPov?: Orientation;
  /** Fixed centre colours → recording camera; calibrated at replay time. */
  cameraPoses?: PoseSample[];
  /** A snapshot for this solve; null means this recording was not calibrated. */
  povTransform?: Orientation | null;
  /** Fixed-frame transitions from search or exact replay of saved legacy video notation. */
  canonicalVideoPath?: CanonicalVideoPath;
  /** Optional standard/inferred notation shown and copied separately from the pose-faithful replay moves. */
  notationMoves?: TimedMove[];
  /** Whether displayed video notation had to carry a grip where pose evidence was absent. */
  povRelabelStatus?: { mode: 'current' | 'pose-fallback' | 'notation-inferred' | 'legacy' | 'legacy-replayed'; fallbackMoveIndices: number[] };
  /** Sparse normalised cube boxes from the camera fitter, for optional export reframing. */
  cameraTrack?: CameraBoxSample[];
};
export interface CameraBoxSample { tMs: number; box: { x:number; y:number; w:number; h:number } }
/** One drilled case. */
export type DrillRow = CaseRecord & { id: string };

/** A solve's video, kept on this device. */
export interface VideoRow {
  solveId: string;
  blob: Blob;
  mime: string;
  markers: VideoMarkers;
  createdAt: number;
}

/** An uploaded wallpaper picture. */
export interface WallpaperRow {
  id: string;
  blob: Blob;
  name: string;
  size: number;
  createdAt: number;
}

interface SettingsRow {
  key: 'app';
  value: Partial<Settings>;
}

class TimerDb extends Dexie {
  sessions!: Table<SessionRow, string>;
  solves!: Table<SolveRow, string>;
  settings!: Table<SettingsRow, string>;
  /** The user's algorithm and learning status per case. */
  algSheet!: Table<SheetEntry, string>;
  drills!: Table<DrillRow, string>;
  videos!: Table<VideoRow, string>;
  /** The user's cubes. */
  cubes!: Table<CubeRow, string>;
  /** The user's lubes; cubes refer to them by id. */
  lubes!: Table<LubeRow, string>;
  /** Uploaded wallpaper pictures; kept on this device like videos, not in backups. */
  wallpapers!: Table<WallpaperRow, string>;

  constructor(name = 'cube-timer') {
    super(name);
    this.version(1).stores({
      sessions: 'id, createdAt',
      solves: 'id, sessionId, [sessionId+finishedAt]',
      settings: 'key',
    });
    this.version(2).stores({ sessions: 'id, createdAt, event' });
    this.version(3).stores({ algSheet: 'caseId', drills: 'id, caseId, at' });
    this.version(4).stores({ videos: 'solveId, createdAt' });
    this.version(5).stores({ cubes: 'id, event, createdAt' });
    this.version(6).stores({ lubes: 'id, createdAt' });
    this.version(7).stores({ wallpapers: 'id, createdAt' });
  }
}

export const db = new TimerDb();

export const newId = (): string => crypto.randomUUID();

/** A session's solves, oldest first. */
export const solvesOf = (sessionId: string): Promise<SolveRow[]> =>
  db.solves.where('[sessionId+finishedAt]').between([sessionId, Dexie.minKey], [sessionId, Dexie.maxKey]).toArray();

export async function createSession(name: string, event: EventId = '333'): Promise<SessionRow> {
  const row: SessionRow = { id: newId(), name, event, createdAt: Date.now() };
  await db.sessions.add(row);
  return row;
}

/** Creates the first session if there is none. Safe to call twice at once (React StrictMode does). */
export async function ensureSession(): Promise<void> {
  await db.transaction('rw', db.sessions, async () => {
    if ((await db.sessions.count()) === 0) await createSession('Session 1');
  });
}

/** The newest session for an event, creating one if the event has none. */
export async function sessionForEvent(event: EventId, name: string): Promise<SessionRow> {
  return db.transaction('rw', db.sessions, async () => {
    const existing = await db.sessions.where('event').equals(event).sortBy('createdAt');
    return existing.at(-1) ?? createSession(name, event);
  });
}

export const renameSession = (id: string, name: string) => db.sessions.update(id, { name });

/** Deletes a session and all of its solves in one transaction. */
export async function deleteSession(id: string): Promise<void> {
  await db.transaction('rw', db.sessions, db.solves, async () => {
    await db.solves.where('sessionId').equals(id).delete();
    await db.sessions.delete(id);
  });
}

/** Writes sessions with their solves in one transaction. */
export async function saveSessions(sessions: readonly Session[]): Promise<void> {
  await db.transaction('rw', db.sessions, db.solves, async () => {
    for (const { solves, ...session } of sessions) {
      await db.sessions.put(session);
      await db.solves.bulkPut(solves.map((s) => ({ ...s, sessionId: session.id })));
    }
  });
}

export async function loadSettings(): Promise<Settings> {
  return withDefaults((await db.settings.get('app'))?.value);
}

export const saveSettings = (value: Settings): Promise<string> => db.settings.put({ key: 'app', value });

/** Every session with its solves, for backups. */
export async function allSessions(): Promise<Session[]> {
  const sessions = await db.sessions.orderBy('createdAt').toArray();
  return Promise.all(
    sessions.map(async (s) => ({
      ...s,
      solves: (await solvesOf(s.id)).map(({ sessionId: _, ...solve }) => solve),
    })),
  );
}

/** Deletes videos whose solve no longer exists (deleted solves keep theirs until the undo window has passed). */
export async function pruneVideos(): Promise<number> {
  const ids = await db.videos.toCollection().primaryKeys();
  const alive = new Set(await db.solves.where('id').anyOf(ids).primaryKeys());
  const orphans = ids.filter((id) => !alive.has(id));
  await db.videos.bulkDelete(orphans);
  return orphans.length;
}

/** Deletes wallpaper pictures the settings no longer use (kept until now so a removal could be undone). */
export async function pruneWallpapers(inUse: string | undefined): Promise<number> {
  const ids = await db.wallpapers.toCollection().primaryKeys();
  const orphans = ids.filter((id) => id !== inUse);
  await db.wallpapers.bulkDelete(orphans);
  return orphans.length;
}

/** Number of videos and bytes they take. */
export async function videoUsage(): Promise<{ count: number; bytes: number }> {
  let bytes = 0;
  let count = 0;
  await db.videos.each((v) => {
    count++;
    bytes += v.blob.size;
  });
  return { count, bytes };
}

/** Writes cubes from a backup; a cube with the same id is replaced. */
export const saveCubes = (cubes: readonly CubeRow[]): Promise<string> => db.cubes.bulkPut([...cubes]);

/** Every cube, for backups. */
export const allCubes = (): Promise<CubeRow[]> => db.cubes.orderBy('createdAt').toArray();

/** Writes lubes from a backup; a lube with the same id is replaced. */
export const saveLubes = (lubes: readonly LubeRow[]): Promise<string> => db.lubes.bulkPut([...lubes]);

/** Every lube, for backups. */
export const allLubes = (): Promise<LubeRow[]> => db.lubes.orderBy('createdAt').toArray();

/** Stores a wallpaper picture and returns its id. */
export async function saveWallpaperImage(file: File): Promise<string> {
  const id = newId();
  await db.wallpapers.add({ id, blob: file, name: file.name.slice(0, 120), size: file.size, createdAt: Date.now() });
  return id;
}

export const deleteWallpaperImage = (id: string): Promise<void> => db.wallpapers.delete(id);
