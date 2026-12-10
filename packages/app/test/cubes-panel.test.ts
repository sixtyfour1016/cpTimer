import { describe, expect, it } from 'vitest';
import { CATALOGUE, defaultSetup, visibleSettings } from '../src/gear/catalogue.js';
import { newCube } from '../src/gear/store.js';
import {
  addLube, applyLubes, defaultChangeKind, describeChanges, applyVersionChange, applySettingChange, dropActiveCube, setupDiffers, splitArchived, stepDrops, stepForKey, summary,
} from '../src/components/cubes-logic.js';

const sw = CATALOGUE.find((m) => m.name === 'SuperWeilong V2')!;
const keysOf = (m: typeof sw, id: string | undefined) => visibleSettings(m, id).map((s) => s.key);

describe('cubes panel helpers', () => {
  it('changing version re-normalises settings: they drop, appear with defaults, and levels are kept', () => {
    const plain = { ...defaultSetup(sw, 'magnetic'), settings: { tension: 6, elasticity: 2 } };
    const twenty = applyVersionChange(sw, plain, '20-m-ball-core-maglev-uv');
    expect(twenty.versionId).toBe('20-m-ball-core-maglev-uv');
    expect(twenty.settings).toEqual({ tension: 6, elasticity: 2, cornerMagnets: 4 });
    const back = applyVersionChange(sw, { ...twenty, settings: { ...twenty.settings, cornerMagnets: 7 } }, 'magnetic-uv');
    expect(Object.keys(back.settings)).toEqual(keysOf(sw, 'magnetic-uv'));
    expect(back.settings).toEqual({ tension: 6, elasticity: 2 });
  });

  it('clamps settings and detects differences', () => {
    const base = defaultSetup(sw);
    const key = Object.keys(base.settings)[0]!;
    const next = applySettingChange(sw, base, key, 999);
    expect(next.settings[key]).toBeLessThan(999);
    expect(setupDiffers(base, base)).toBe(false);
    expect(setupDiffers(base, next)).toBe(true);
    expect(setupDiffers(base, applyLubes(base, [{ lubeId: 'l1', name: 'x', drops: 1 }]))).toBe(true);
    expect(setupDiffers(applyLubes(base, [{ name: '  ', drops: 1 }]), base)).toBe(false);
  });

  it('arrow keys step within range', () => {
    expect(stepForKey('ArrowRight', 3, 1, 5)).toBe(4);
    expect(stepForKey('ArrowRight', 5, 1, 5)).toBe(5);
    expect(stepForKey('ArrowLeft', 1, 1, 5)).toBe(1);
    expect(stepForKey('End', 2, 1, 5)).toBe(5);
    expect(stepForKey('a', 2, 1, 5)).toBeNull();
  });

  it('summarises and splits cubes', () => {
    const c = newCube({ name: 'x', event: '333', setup: { settings: {}, lubes: [{ lubeId: 'a', name: 'DNM-37', drops: 2 }, { lubeId: 'b', name: 'Martian Lube', drops: 3 }] } });
    expect(summary(c)).toBe('DNM-37 ×2, Martian Lube ×3');
    // names follow the lube list; a lube that is gone reads from the snapshot
    expect(summary(c, c.setup, [{ id: 'a', modelId: null, name: 'Half-used DNM-37', createdAt: 0 }])).toBe('Half-used DNM-37 ×2, Martian Lube ×3');
    const arch = { ...c, archived: true };
    expect(splitArchived([c, arch])).toEqual({ live: [c], archived: [arch] });
  });

  it('lube rows: blanks ignored for dirty check, drops clamp', () => {
    const base = defaultSetup(sw);
    const withBlank = { ...base, lubes: [{ name: '', drops: 1 }] };
    expect(setupDiffers(base, withBlank)).toBe(false);
    expect(applyLubes(withBlank, withBlank.lubes!).lubes).toBeUndefined();
    const row = { id: 'q', modelId: null, name: 'Q', createdAt: 0 };
    expect(addLube(addLube(undefined, row), row)).toEqual([{ lubeId: 'q', name: 'Q', drops: 1 }]);
    expect(stepDrops(99, 1)).toBe(99);
    expect(stepDrops(1, -1)).toBe(1);
    expect(stepDrops(NaN, 0)).toBe(1);
  });
});

describe('dropActiveCube', () => {
  it('removes entries for the deleted cube only, and reports no change otherwise', () => {
    expect(dropActiveCube({ '333': 'a', '222': 'b' }, 'a')).toEqual({ '222': 'b' });
    expect(dropActiveCube({ '333': 'a', '222': 'a' }, 'a')).toEqual({});
    expect(dropActiveCube({ '333': 'a' }, 'z')).toBeNull();
    expect(dropActiveCube(undefined, 'a')).toBeNull();
  });
});

describe('save-change summary', () => {
  it('describes setting and lube edits and defaults the kind', () => {
    const base = defaultSetup(sw);
    const key = visibleSettings(sw, base.versionId)[0]!;
    const cur = base.settings[key.key] ?? key.defaultValue;
    const next = applySettingChange(sw, base, key.key, cur === key.max ? cur - 1 : cur + 1);
    expect(describeChanges(sw, base, next)).toEqual([`${key.label} ${cur} → ${next.settings[key.key]}`]);
    expect(defaultChangeKind(base, next)).toBe('settings');
    const lubed = { ...next, lubes: [{ name: 'DNM-37', drops: 2 }] };
    expect(describeChanges(sw, next, lubed).at(-1)).toBe('+2 drops DNM-37');
    expect(describeChanges(sw, lubed, { ...lubed, lubes: [{ name: 'DNM-37', drops: 3 }] })).toEqual(['DNM-37 2 → 3 drops']);
    expect(describeChanges(sw, lubed, { ...lubed, lubes: [] })).toEqual(['Removed DNM-37']);
    expect(defaultChangeKind(base, lubed)).toBe('lube');
  });
});
