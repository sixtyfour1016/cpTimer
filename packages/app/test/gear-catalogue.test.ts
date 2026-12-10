import { describe, expect, it } from 'vitest';
import {
  CATALOGUE, brands, defaultSetup, describeSetup, findModel, migrateCube, migrateSetup, modelsFor, normaliseSetup, brandCounts, defaultPuzzle, puzzles, searchModels, visibleSettings,
} from '../src/gear/catalogue.js';

const keys = (m: { settings: readonly { key: string }[] }) => m.settings.map((x) => x.key);

describe('catalogue data', () => {
  it('has well over 100 models with unique ids, each with at least one uniquely named version', () => {
    expect(CATALOGUE.length).toBeGreaterThanOrEqual(110);
    expect(new Set(CATALOGUE.map((m) => m.id)).size).toBe(CATALOGUE.length);
    for (const m of CATALOGUE) {
      expect(m.versions.length, m.id).toBeGreaterThan(0);
      expect(new Set(m.versions.map((v) => v.id)).size, m.id).toBe(m.versions.length);
      if (m.versions.length === 1) expect(m.versions[0]!.label).toBe('Standard');
    }
  });
  it('has sane settings', () => {
    for (const m of CATALOGUE) {
      for (const v of m.versions) {
        for (const s of v.settings) {
          expect(s.defaultValue, `${m.id}.${v.id}.${s.key}`).toBeGreaterThanOrEqual(s.min);
          expect(s.defaultValue, `${m.id}.${v.id}.${s.key}`).toBeLessThanOrEqual(s.max);
        }
        expect(new Set(keys(v)).size).toBe(v.settings.length);
      }
    }
  });
  it('popular 3x3 families have 2-6 versions', () => {
    for (const id of ['moyu-weilong-v11', 'moyu-superweilong-v2', 'moyu-rs3-m-v5', 'moyu-pb-wr', 'gan-12-maglev', 'gan-v100', 'qiyi-tornado']) {
      const n = findModel(id)!.versions.length;
      expect(n, id).toBeGreaterThanOrEqual(2);
      expect(n, id).toBeLessThanOrEqual(6);
    }
  });
  it('GAN V100 has no corner magnets in any version', () => {
    const m = findModel('gan-v100')!;
    for (const v of m.versions) expect(keys(v)).toEqual(['tension', 'elasticity']);
  });
  it('lists brands, spelled one way each', () => {
    expect(brands()).toContain('Moyu');
    const lower = brands().map((b) => b.toLowerCase());
    expect(new Set(lower).size).toBe(lower.length);
  });
  it('has the newer flagships', () => {
    const g17 = findModel('gan-17-magdrive')!;
    expect(g17.versions.map((v) => v.label)).toContain('MagDrive');
    for (const v of g17.versions) expect(keys(v)).toContain('cornerMagnets');
    expect(findModel('moyu-weilong-ferrocore-v2')!.versions.length).toBeGreaterThanOrEqual(2);
    expect(findModel('moyu-weilong-ferrocore-wrm-v10')).toBeDefined();
    expect(findModel('gan-16')).toBeDefined();
  });
});

describe('WeiLong V11 and SuperWeilong V2', () => {
  it('only the 20-M versions have corner magnets', () => {
    for (const id of ['moyu-weilong-v11', 'moyu-superweilong-v2']) {
      const m = findModel(id)!;
      for (const v of m.versions) {
        const has = keys(v).includes('cornerMagnets');
        expect(has, `${id} ${v.label}`).toBe(v.label.startsWith('20-M'));
      }
      expect(keys({ settings: visibleSettings(m, 'magnetic') })).toEqual(['tension', 'elasticity']);
    }
    expect(findModel('moyu-weilong-v11')!.versions.map((v) => v.label)).toEqual([
      'Magnetic', 'Magnetic + UV', '8-M Ball-Core + UV', '20-M Ball-Core + MagLev + UV',
      '20-M Ball-Core + MagLev + UV (18th Anniversary Edition)', 'SE (Magnetic)',
    ]);
  });
  it('defaults to the first version and describes with the version label', () => {
    const m = findModel('moyu-weilong-v11')!;
    expect(defaultSetup(m)).toEqual({ versionId: 'magnetic', settings: { tension: 4, elasticity: 4 } });
    const setup = defaultSetup(m, '20-m-ball-core-maglev-uv');
    expect(setup.settings.cornerMagnets).toBe(4);
    expect(describeSetup(m, { ...setup, settings: { tension: 5, elasticity: 3, cornerMagnets: 6 } }))
      .toBe('20-M Ball-Core + MagLev + UV · T5 E3 C6');
  });
});

describe('PB WR', () => {
  const pb = findModel('moyu-pb-wr')!;
  it('has the 20-M version and the signature, with identical hardware', () => {
    expect(pb.event).toBe('333');
    expect(pb.versions.map((v) => v.label)).toEqual(['20-M Ball-Core + MagLev + UV', 'Yiheng Wang Signature']);
    expect(pb.versions[1]!.settings).toEqual(pb.versions[0]!.settings);
    expect(keys(pb.versions[0]!)).toEqual(['tension', 'elasticity', 'cornerMagnets']);
    expect(defaultSetup(pb).settings.cornerMagnets).toBe(4);
  });
});

describe('normaliseSetup', () => {
  const m = findModel('moyu-weilong-v11')!;
  it('clamps, fills and drops settings the version does not have', () => {
    const n = normaliseSetup(m, {
      versionId: 'magnetic', settings: { tension: 99, cornerMagnets: 5, nope: 1 },
    });
    expect(n).toEqual({ versionId: 'magnetic', settings: { tension: 8, elasticity: 4 } });
  });
  it('falls back to the first version for an unknown one', () => {
    expect(normaliseSetup(m, { versionId: 'bogus', settings: {} }).versionId).toBe('magnetic');
  });
  it('clamps low', () => {
    const n = normaliseSetup(m, { versionId: '20-m-ball-core-maglev-uv', settings: { tension: -3, cornerMagnets: 9 } });
    expect(n.settings).toEqual({ tension: 1, elasticity: 4, cornerMagnets: 8 });
  });
});

describe('migration of option-based setups', () => {
  const wl = findModel('moyu-weilong-v11')!;
  const pb = findModel('moyu-pb-wr')!;
  it('maps old options to the closest version', () => {
    expect(migrateSetup({ options: { coating: 'uv', magnets: '20' }, settings: { tension: 5 } }, wl))
      .toEqual({ versionId: '20-m-ball-core-maglev-uv', settings: { tension: 5 } });
    expect(migrateSetup({ options: { coating: 'uv', magnets: '8' }, settings: {} }, wl).versionId).toBe('8-m-ball-core-uv');
    expect(migrateSetup({ options: { edition: 'yiheng' }, settings: {} }, pb).versionId).toBe('yiheng-wang-signature');
    expect(migrateSetup({ options: { edition: 'anniversary', magnets: '20' }, settings: {} }, wl).versionId)
      .toBe('20-m-ball-core-maglev-uv-18th-anniversary-edition');
  });
  it('falls back to the first version, and stays tolerant', () => {
    expect(migrateSetup({ options: { finish: 'stickered' }, settings: {} }, wl).versionId).toBe('magnetic');
    expect(migrateSetup({ options: { x: 1 }, settings: {} })).toEqual({ settings: {} });
    expect(migrateSetup({ options: 5, settings: 7 }, wl)).toEqual({ versionId: 'magnetic', settings: {} });
  });
  it('migrates stored cubes with their model, and describes a legacy solve setup', () => {
    const cube = migrateCube({
      id: 'c', modelId: wl.id, name: 'x', event: '333', createdAt: 1,
      setup: { options: { magnets: '20' }, settings: {} } as never,
      log: [{ at: 1, kind: 'settings', note: '', setup: { options: { magnets: '8' }, settings: {} } as never }],
    });
    expect(cube.setup.versionId).toBe('20-m-ball-core-maglev-uv');
    expect(cube.log[0]!.setup.versionId).toBe('8-m-ball-core-uv');
    expect(describeSetup(wl, { options: { magnets: '20' }, settings: { tension: 3 } } as never)).toContain('20-M');
  });
});

describe('searchModels', () => {
  it('is case-insensitive and ranks prefixes first', () => {
    const r = searchModels('GAN');
    expect(r.length).toBeGreaterThan(3);
    expect(r[0]!.brand).toBe('GAN');
    const t = searchModels('tornado').map((x) => x.id);
    expect(t).toContain('qiyi-tornado');
    // name-prefix matches come before mid-string matches
    const w = searchModels('weilong');
    const firstMid = w.findIndex((x) => !x.name.toLowerCase().startsWith('weilong'));
    const lastPrefix = w.map((x) => x.name.toLowerCase().startsWith('weilong')).lastIndexOf(true);
    if (firstMid >= 0) expect(lastPrefix).toBeLessThan(firstMid);
  });
  it('filters by event', () => {
    const r = searchModels('', 'pyram');
    expect(r.length).toBeGreaterThan(0);
    expect(r.every((m) => m.event === 'pyram')).toBe(true);
    expect(searchModels('zzzz')).toEqual([]);
  });
});

describe('magnet scale', () => {
  it('every magnet setting runs strong to weak with a mid default', () => {
    for (const m of CATALOGUE) {
      for (const s of m.versions.flatMap((v) => v.settings).filter((x) => /magnets$/i.test(x.key))) {
        expect(s.lowLabel, `${m.id}.${s.key}`).toBe('strong');
        expect(s.highLabel, `${m.id}.${s.key}`).toBe('weak');
        expect(s.defaultValue).toBe(Math.ceil(s.max / 2));
      }
    }
  });
});

describe('lubes', () => {
  const m = findModel('gan-v100')!;
  it('keeps lubes and shows them compactly', () => {
    const setup = normaliseSetup(m, { settings: {}, lubes: [{ name: 'DNM-37', drops: 2 }, { name: 'Martian Lube', drops: 3 }] });
    expect(setup.lubes).toHaveLength(2);
    expect(describeSetup(m, setup)).toBe('Standard · T4 E4 · DNM-37 ×2, Martian ×3');
    expect(describeSetup(m, defaultSetup(m))).not.toContain('×');
  });
  it('migrates a legacy lube string', () => {
    const legacy = { options: {}, settings: {}, lube: 'Weight 5' };
    expect(migrateSetup(legacy).lubes).toEqual([{ name: 'Weight 5', drops: 1 }]);
    expect(normaliseSetup(m, legacy as never).lubes).toEqual([{ name: 'Weight 5', drops: 1 }]);
    expect(migrateSetup(null)).toEqual({ settings: {} });
    const cube = migrateCube({
      id: 'c', modelId: null, name: 'x', event: '333', createdAt: 1, setup: legacy as never,
      log: [{ at: 1, kind: 'lube', note: '', setup: legacy as never }],
    });
    expect(cube.log[0]!.setup.lubes).toEqual([{ name: 'Weight 5', drops: 1 }]);
  });
});

describe('add-cube steps', () => {
  it('lists puzzles with names', () => {
    expect(puzzles().map((p) => p.name)).toEqual(['3x3x3', '2x2x2', '4x4x4', '5x5x5', '6x6x6', '7x7x7', 'Pyraminx', 'Megaminx', 'Skewb', 'Square-1', 'Clock']);
    expect(defaultPuzzle('444')).toBe('444');
    expect(defaultPuzzle('333oh')).toBe('333');
  });
  it('brands and models are per puzzle', () => {
    expect(brands('pyram')).toEqual(['Moyu', 'QiYi']);
    expect(modelsFor('Moyu', 'sq1').length).toBeGreaterThan(0);
    expect(brandCounts('333').find((b) => b.brand === 'Moyu')!.count).toBe(modelsFor('Moyu', '333').length);
    expect(modelsFor('Moyu', 'sq1').map((x) => x.name)).toContain('Weilong Square-1');
    expect(searchModels('weilong', '333').every((x) => x.event === '333')).toBe(true);
  });
});
