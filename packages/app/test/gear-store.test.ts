import { describe, expect, it } from 'vitest';
import { parseBackup, toBackup } from '../src/data/backup.js';
import { DEFAULT_SETTINGS, withDefaults } from '../src/data/settings.js';
import { activeCubeFor, cubeFieldsOf, newCube, withActiveCube, withLogEntry } from '../src/gear/store.js';

const setupA = { versionId: 'magnetic-uv', settings: { tension: 5 } };
const setupB = { versionId: 'magnetic-uv', settings: { tension: 3 }, lubes: [{ lubeId: 'l1', name: 'Weight 5', drops: 1 }] };

describe('gear store helpers', () => {
  it('newCube fills id, time and an empty log', () => {
    const a = newCube({ name: 'Main', event: '333' });
    const b = newCube({ name: 'Other', event: '333' });
    expect(a.id).not.toBe(b.id);
    expect(a.log).toEqual([]);
    expect(a.modelId).toBeNull();
    expect(a.createdAt).toBeGreaterThan(0);
  });

  it('a log entry is appended and becomes the current setup', () => {
    const cube = newCube({ name: 'Main', event: '333', setup: setupA });
    const next = withLogEntry(cube, 'lube', 'relubed', setupB, 123);
    expect(next.setup).toEqual(setupB);
    expect(next.log).toEqual([{ at: 123, kind: 'lube', note: 'relubed', setup: setupB }]);
    expect(cube.log).toEqual([]);
  });

  it('keeps one active cube per event', () => {
    const c3 = newCube({ name: 'Main', event: '333' });
    const c4 = newCube({ name: 'Four', event: '444' });
    let active = withActiveCube(DEFAULT_SETTINGS, '333', c3.id);
    active = withActiveCube({ activeCube: active }, '444', c4.id);
    const settings = { activeCube: active };
    expect(activeCubeFor(settings, '333', [c3, c4])).toBe(c3);
    expect(activeCubeFor(settings, '444', [c3, c4])).toBe(c4);
    expect(activeCubeFor(settings, '222', [c3, c4])).toBeUndefined();
    expect(withActiveCube(settings, '333', null)).toEqual({ '444': c4.id });
  });

  it('ignores an archived, deleted or wrong-event active cube', () => {
    const c = newCube({ name: 'Main', event: '333' });
    const settings = { activeCube: { '333': c.id, '444': c.id } };
    expect(activeCubeFor(settings, '333', [{ ...c, archived: true }])).toBeUndefined();
    expect(activeCubeFor(settings, '333', [])).toBeUndefined();
    expect(activeCubeFor(settings, '444', [c])).toBeUndefined();
  });

  it('a solve snapshot is a copy that later edits do not change', () => {
    const cube = newCube({ name: 'Main', event: '333', setup: setupA });
    const fields = cubeFieldsOf(cube);
    expect(fields.cubeId).toBe(cube.id);
    expect(fields.cubeSetup).toEqual(setupA);
    expect(fields.cubeSetup).not.toBe(cube.setup);
    const edited = withLogEntry(cube, 'settings', '', setupB, 1);
    expect(fields.cubeSetup).toEqual(setupA);
    expect(edited.setup).toEqual(setupB);
    expect(cubeFieldsOf(undefined)).toEqual({});
  });

  it('settings without activeCube load with an empty map', () => {
    expect(withDefaults({}).activeCube).toEqual({});
  });
});

describe('backup with cubes', () => {
  const cube = newCube({ name: 'Main', event: '333', setup: setupA });
  it('round-trips cubes', () => {
    const b = toBackup([], DEFAULT_SETTINGS, 1, [cube]);
    expect(parseBackup(JSON.stringify(b)).cubes).toEqual([cube]);
  });
  it('old backups without cubes still parse, and none are written when there are none', () => {
    const b = toBackup([], DEFAULT_SETTINGS, 1, []);
    expect('cubes' in b).toBe(false);
    expect(parseBackup(JSON.stringify(b)).cubes).toBeUndefined();
  });
  it('rejects malformed cubes', () => {
    const b = { ...toBackup([], DEFAULT_SETTINGS, 1), cubes: 5 };
    expect(() => parseBackup(JSON.stringify(b))).toThrow(/cubes/);
  });
});
