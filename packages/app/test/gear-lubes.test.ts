import { describe, expect, it } from 'vitest';
import { parseBackup, toBackup } from '../src/data/backup.js';
import { DEFAULT_SETTINGS } from '../src/data/settings.js';
import { newCube } from '../src/gear/store.js';
import {
  LUBE_CATALOGUE, cubesUsing, describeLubeList, findLube, legacyLubeId, lubeLabel, migrateCubeLubes, readCubes, readLubes,
  searchLubes, snapshotLubes,
} from '../src/gear/lubes.js';
import { applyLubes, applySettingChange } from '../src/components/cubes-logic.js';
import { CATALOGUE, defaultSetup } from '../src/gear/catalogue.js';
import type { LubeRow } from '../src/gear/types.js';

const row = (id: string, name: string): LubeRow => ({ id, modelId: null, name, createdAt: 1 });

describe('lube catalogue', () => {
  it('has unique ids and the well-known lubes', () => {
    const ids = LUBE_CATALOGUE.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(LUBE_CATALOGUE.length).toBeGreaterThanOrEqual(30);
    expect(findLube('dnm-dnm-37')).toBeUndefined();
    expect(lubeLabel(findLube('dnm-37')!)).toBe('DNM-37');
    expect(lubeLabel(findLube('traxxas-oil-50k')!)).toBe('Traxxas Oil 50k');
  });
  it('searches brand, name, kind and viscosity by word', () => {
    expect(searchLubes('dnm 82').map((m) => m.id)).toEqual(['dnm-82']);
    expect(searchLubes('traxxas').length).toBeGreaterThanOrEqual(3);
    expect(searchLubes('grease').every((m) => m.kind === 'grease')).toBe(true);
    expect(searchLubes('')).toHaveLength(LUBE_CATALOGUE.length);
    expect(searchLubes('zzzz')).toEqual([]);
  });
});

describe('lube lists', () => {
  it('reads entries tolerantly, including the legacy string', () => {
    expect(readLubes({ lube: ' Weight 5 ' })).toEqual([{ name: 'Weight 5', drops: 1 }]);
    expect(readLubes({ lubes: [{ name: 'A', drops: 500 }, { lubeId: 'x', drops: 'n' }, {}, null] })).toEqual([
      { name: 'A', drops: 99 }, { lubeId: 'x', name: '', drops: 1 },
    ]);
    expect(readLubes(undefined)).toEqual([]);
  });
  it('shows names from the lube list, else the snapshot, else "removed lube"', () => {
    const lubes = [{ lubeId: 'a', name: 'old', drops: 2 }, { lubeId: 'gone', name: 'Snap', drops: 1 }, { lubeId: 'z', name: '', drops: 1 }];
    const rows = [row('a', 'Half-used DNM-37')];
    expect(describeLubeList(lubes, rows)).toBe('Half-used DNM-37 ×2, Snap ×1, removed lube ×1');
    expect(snapshotLubes(lubes, rows)[0]!.name).toBe('Half-used DNM-37');
    expect(snapshotLubes(lubes, rows)[1]!.name).toBe('Snap');
  });
  it('finds the cubes using a lube', () => {
    const a = newCube({ name: 'a', event: '333', setup: { settings: {}, lubes: [{ lubeId: 'l', name: 'L', drops: 1 }] } });
    const b = newCube({ name: 'b', event: '333' });
    expect(cubesUsing('l', [a, b]).map((c) => c.name)).toEqual(['a']);
  });
  it('keeps lube ids when the version or a setting changes', () => {
    const m = CATALOGUE.find((x) => x.event === '333' && x.versions.length > 0)!;
    const setup = { ...defaultSetup(m), lubes: [{ lubeId: 'l', name: 'L', drops: 2 }] };
    const key = Object.keys(setup.settings)[0]!;
    expect(applySettingChange(m, setup, key, 3).lubes).toEqual(setup.lubes);
    expect(applyLubes(setup, [{ name: '', drops: 1 }]).lubes).toBeUndefined();
  });
});

describe('migration of name-based lubes', () => {
  const legacy = () =>
    newCube({
      id: 'c1', name: 'Main', event: '333',
      setup: { settings: {}, lubes: [{ name: 'dnm-37', drops: 2 }, { name: 'Homemade', drops: 1 }] } as never,
      log: [{ at: 1, kind: 'lube', note: '', setup: { settings: {}, lubes: [{ name: 'DNM-37', drops: 1 }] } as never }],
    });

  it('finds or creates lube rows by case-insensitive name and links the catalogue', () => {
    const r = migrateCubeLubes(legacy(), [], 5);
    expect(r.legacy).toBe(true);
    expect(r.created.map((x) => x.id)).toEqual([legacyLubeId('dnm-37'), legacyLubeId('Homemade')]);
    expect(r.created[0]).toMatchObject({ modelId: 'dnm-37', name: 'dnm-37', kind: 'silicone' });
    expect(r.created[1]!.modelId).toBeNull();
    const [a, b] = r.cube.setup.lubes!;
    expect(a).toEqual({ lubeId: legacyLubeId('dnm-37'), name: 'dnm-37', drops: 2 });
    expect(b!.lubeId).toBe(legacyLubeId('Homemade'));
    // the log entry shares the same lube despite the different case
    expect(r.cube.log[0]!.setup.lubes![0]!.lubeId).toBe(legacyLubeId('dnm-37'));
    expect(r.created).toHaveLength(2);
  });
  it('reuses an existing row with the same name and is idempotent', () => {
    const rows = [row('mine', 'Homemade')];
    const first = readCubes([legacy()], rows, 5);
    expect(first.cubes[0]!.setup.lubes![1]!.lubeId).toBe('mine');
    expect(first.created.map((x) => x.id)).toEqual([legacyLubeId('dnm-37')]);
    const again = readCubes(first.cubes, [...rows, ...first.created], 6);
    expect(again.legacy).toBe(false);
    expect(again.created).toEqual([]);
    expect(again.cubes).toEqual(first.cubes);
  });
  it('converts the oldest single `lube` string and tolerates junk', () => {
    const old = newCube({ name: 'o', event: '333', setup: { settings: {}, lube: 'Weight 5' } as never, log: undefined as never });
    const r = readCubes([old], [], 1);
    expect(r.cubes[0]!.setup.lubes).toEqual([{ lubeId: legacyLubeId('Weight 5'), name: 'Weight 5', drops: 1 }]);
    expect(r.created[0]!.modelId).toBe('weight-5');
  });
  it('shows the current lube name on a cube, not the stale snapshot', () => {
    const c = newCube({ name: 'c', event: '333', setup: { settings: {}, lubes: [{ lubeId: 'l', name: 'Old', drops: 1 }] } });
    expect(readCubes([c], [row('l', 'New')]).cubes[0]!.setup.lubes![0]!.name).toBe('New');
    expect(readCubes([c], []).cubes[0]!.setup.lubes![0]!.name).toBe('Old');
  });
});

describe('backup with lubes', () => {
  const sessionWith = (cubeSetup: unknown) => ({
    id: 's', name: 'S', event: '333', createdAt: 1,
    solves: [{ id: 'x', timeMs: 1000, penalty: 'none', scramble: '', finishedAt: 5, cubeId: 'c1', cubeSetup }],
  });

  it('round-trips lubes and the ids on cubes and solves', () => {
    const lubes = [row('l1', 'DNM-37')];
    const setup = { settings: {}, lubes: [{ lubeId: 'l1', name: 'DNM-37', drops: 2 }] };
    const cube = newCube({ id: 'c1', name: 'Main', event: '333', setup });
    const text = JSON.stringify(toBackup([sessionWith(setup)] as never, DEFAULT_SETTINGS, 1, [cube], lubes));
    const back = parseBackup(text);
    expect(back.lubes).toEqual(lubes);
    expect(back.cubes![0]!.setup.lubes).toEqual(setup.lubes);
    expect(back.sessions[0]!.solves[0]!.cubeSetup!.lubes).toEqual(setup.lubes);
  });
  it('omits lubes when there are none, and old backups still parse', () => {
    expect(toBackup([], DEFAULT_SETTINGS, 1, undefined, []).lubes).toBeUndefined();
    const old = JSON.stringify(toBackup([], DEFAULT_SETTINGS, 1));
    expect(parseBackup(old).lubes).toBeUndefined();
    expect(() => parseBackup(JSON.stringify({ ...JSON.parse(old), lubes: 3 }))).toThrow(/lubes/);
  });
  it('converts a pre-lube-list backup: cubes get lube ids, solve snapshots keep names and link when they match', () => {
    const legacySetup = { settings: {}, lubes: [{ name: 'DNM-37', drops: 2 }] };
    const cube = newCube({ id: 'c1', name: 'Main', event: '333', setup: legacySetup as never });
    const text = JSON.stringify(toBackup([sessionWith({ settings: {}, lubes: [{ name: 'dnm-37', drops: 2 }, { name: 'Unknown', drops: 1 }] })] as never, DEFAULT_SETTINGS, 1, [cube]));
    const back = parseBackup(text);
    expect(back.lubes!.map((l) => l.id)).toEqual([legacyLubeId('DNM-37')]);
    expect(back.cubes![0]!.setup.lubes![0]!.lubeId).toBe(legacyLubeId('DNM-37'));
    const snap = back.sessions[0]!.solves[0]!.cubeSetup!.lubes!;
    expect(snap[0]).toEqual({ lubeId: legacyLubeId('DNM-37'), name: 'dnm-37', drops: 2 });
    expect(snap[1]).toEqual({ name: 'Unknown', drops: 1 });
  });
});
