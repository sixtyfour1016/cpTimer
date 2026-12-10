/**
 * Import from a csTimer export (the .txt file from Export → "to file").
 *
 * The file is JSON with one key per session, "session1", "session2", …, each
 * an array of solves, plus a "properties" object whose "sessionData" (a JSON
 * string in current versions, an object in some older ones) names each
 * session and its scramble type.
 *
 * A solve is `[[penalty, timeMs, ...splits], scramble, comment, unixSeconds, ...]`
 * where penalty is 0 (OK), 2000 (+2) or -1 (DNF) and timeMs excludes the
 * penalty. Splits (multi-phase timing) and anything after the timestamp
 * (csTimer's own reconstructions) are not imported yet.
 */
import type { Penalty } from '../result.js';
import type { EventId, Session, Solve } from '../session.js';

export interface CsTimerImport {
  sessions: Session[];
  /** Solves that could not be read, with the reason, so the UI can report them instead of losing them silently. */
  skipped: Array<{ session: string; index: number; reason: string }>;
}

/** Makes ids for the imported sessions and solves, e.g. crypto.randomUUID. */
export type MakeId = () => string;

export function importCsTimer(text: string, makeId: MakeId): CsTimerImport {
  const root: unknown = JSON.parse(text);
  if (!isRecord(root)) throw new Error('not a csTimer export: expected a JSON object');

  const meta = readSessionData(root.properties);
  const keys = Object.keys(root)
    .filter((k) => /^session\d+$/.test(k))
    .sort((a, b) => sessionNumber(a) - sessionNumber(b));
  if (keys.length === 0) throw new Error('not a csTimer export: no sessions found');

  const sessions: Session[] = [];
  const skipped: CsTimerImport['skipped'] = [];

  for (const key of keys) {
    const raw = root[key];
    const info = meta[String(sessionNumber(key))];
    const name = info?.name ?? String(sessionNumber(key));
    const id = makeId();
    const solves: Solve[] = [];
    (Array.isArray(raw) ? raw : []).forEach((entry, index) => {
      const solve = readSolve(entry, makeId);
      if (typeof solve === 'string') skipped.push({ session: name, index, reason: solve });
      else solves.push(solve);
    });
    sessions.push({
      id,
      name,
      event: eventFor(info?.scrType),
      createdAt: solves[0]?.finishedAt ?? 0,
      solves,
    });
  }
  return { sessions, skipped };
}

interface SessionInfo {
  name?: string;
  scrType?: string;
}

function readSessionData(properties: unknown): Record<string, SessionInfo> {
  if (!isRecord(properties)) return {};
  let data: unknown = properties.sessionData;
  if (typeof data === 'string') {
    try {
      data = JSON.parse(data);
    } catch {
      return {};
    }
  }
  if (!isRecord(data)) return {};
  const out: Record<string, SessionInfo> = {};
  for (const [k, v] of Object.entries(data)) {
    if (!isRecord(v)) continue;
    const opt = isRecord(v.opt) ? v.opt : {};
    out[k] = {
      name: v.name === undefined ? undefined : String(v.name),
      scrType: typeof opt.scrType === 'string' ? opt.scrType : undefined,
    };
  }
  return out;
}

/** Returns the solve, or the reason it was skipped. */
function readSolve(entry: unknown, makeId: MakeId): Solve | string {
  if (!Array.isArray(entry)) return 'not an array';
  const [timing, scramble, comment, seconds] = entry as unknown[];
  if (!Array.isArray(timing) || timing.length < 2) return 'missing time';
  const [code, timeMs] = timing as unknown[];
  if (typeof timeMs !== 'number' || !Number.isFinite(timeMs) || timeMs < 0) return 'invalid time';
  const penalty = penaltyFor(code);
  if (penalty === null) return `unknown penalty code ${String(code)}`;

  const solve: Solve = {
    id: makeId(),
    timeMs,
    penalty,
    scramble: typeof scramble === 'string' ? scramble : '',
    finishedAt: typeof seconds === 'number' ? seconds * 1000 : 0,
  };
  if (typeof comment === 'string' && comment !== '') solve.comment = comment;
  return solve;
}

function penaltyFor(code: unknown): Penalty | null {
  if (code === 0) return 'OK';
  if (code === 2000) return '+2';
  if (code === -1) return 'DNF';
  return null;
}

/**
 * csTimer scramble types to WCA event ids. Unlisted types (training subsets,
 * other puzzles) keep csTimer's name, prefixed so they never collide with a
 * WCA id.
 */
const EVENT_BY_SCRAMBLE_TYPE: Record<string, EventId> = {
  '333': '333',
  '222so': '222',
  '444wca': '444',
  '555wca': '555',
  '666wca': '666',
  '777wca': '777',
  '333ni': '333bf',
  '333fm': '333fm',
  '333oh': '333oh',
  clkwca: 'clock',
  mgmp: 'minx',
  pyrso: 'pyram',
  skbso: 'skewb',
  sqrs: 'sq1',
  '444bld': '444bf',
  '555bld': '555bf',
  r3ni: '333mbf',
};

function eventFor(scrType: string | undefined): EventId {
  if (scrType === undefined) return '333';
  return EVENT_BY_SCRAMBLE_TYPE[scrType] ?? `cstimer:${scrType}`;
}

const sessionNumber = (key: string) => Number(key.slice('session'.length));

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
