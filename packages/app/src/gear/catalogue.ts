/**
 * The cube catalogue. Model and version names are real; the adjustable settings and their ranges
 * are plausible rather than authoritative. No brand assets are used.
 */
import type { EventId } from '@cube/timer';
import type { CubeLube, CubeRow, CubeModel, CubeSetup, CubeVersion, SettingSpec } from './types.js';

const slug = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const tension = (max = 8, defaultValue = 4): SettingSpec => ({
  key: 'tension', label: 'Tension', min: 1, max, defaultValue, lowLabel: 'loose', highLabel: 'tight',
});
const elasticity = (max = 8, defaultValue = 4): SettingSpec => ({
  key: 'elasticity', label: 'Elasticity', min: 1, max, defaultValue, lowLabel: 'soft', highLabel: 'firm',
});
const corner = (max = 8, defaultValue = 4): SettingSpec => ({
  key: 'cornerMagnets', label: 'Corner magnets', min: 1, max, defaultValue, lowLabel: 'strong', highLabel: 'weak',
});
const edge = (max = 8, defaultValue = 4): SettingSpec => ({
  key: 'edgeMagnets', label: 'Edge magnets', min: 1, max, defaultValue, lowLabel: 'strong', highLabel: 'weak',
});
const centre = (max = 8, defaultValue = 4): SettingSpec => ({
  key: 'centreMagnets', label: 'Centre magnets', min: 1, max, defaultValue, lowLabel: 'strong', highLabel: 'weak',
});

const ver = (label: string, settings: readonly SettingSpec[]): CubeVersion => ({ id: slug(label), label, settings });
const std = (settings: readonly SettingSpec[]): CubeVersion[] => [ver('Standard', settings)];

const model = (brand: string, name: string, event: EventId, versions: readonly CubeVersion[]): CubeModel => ({
  id: slug(`${brand} ${name}`), brand, name, event, versions,
});

const MAGNETIC = ['Magnetic', 'Magnetic + UV'];
const TE = [tension(), elasticity()];
const TEC = [tension(), elasticity(), corner()];
const TE5 = [tension(5, 3), elasticity(5, 3)];
const TE10 = [tension(10, 5), elasticity(10, 5)];
const TEC10 = [tension(10, 5), elasticity(10, 5), corner(10, 5)];
const T5 = [tension(5, 3)];
const TEC5 = [tension(5, 3), elasticity(5, 3), corner(5, 3)];
const TEE = [...TEC, edge()];
const M20 = '20-M Ball-Core + MagLev + UV';
/** Magnetic / Magnetic + UV families, optionally with a 20-M MagLev flagship build. */
const family = (base: readonly SettingSpec[], flagship?: readonly SettingSpec[]): CubeVersion[] => [
  ver('Magnetic', base), ver('Magnetic + UV', base), ...(flagship ? [ver(M20, flagship)] : []),
];

export const CATALOGUE: readonly CubeModel[] = [
  // ---- 3x3: MoYu ----
  model('Moyu', 'WeiLong V11', '333', [
    ver('Magnetic', TE),
    ver('Magnetic + UV', TE),
    ver('8-M Ball-Core + UV', TE),
    ver('20-M Ball-Core + MagLev + UV', TEC),
    ver('20-M Ball-Core + MagLev + UV (18th Anniversary Edition)', TEC),
    ver('SE (Magnetic)', TE),
  ]),
  model('Moyu', 'WeiLong V10', '333', [
    ver('Magnetic', TE), ver('Magnetic + UV', TE), ver('20-M Ball-Core + UV', TEC),
  ]),
  model('Moyu', 'WeiLong WR M V9', '333', [ver('Magnetic', TE), ver('Magnetic + UV', TE)]),
  model('Moyu', 'WeiLong Ferrocore V2', '333', [ver('Matte', TEC), ver('UV Coated', TEC)]),
  model('Moyu', 'WeiLong Ferrocore WRM V10', '333', [
    ver('Special Edition', TEC), ver('Special Edition UV', TEC),
  ]),
  model('Moyu', 'SuperWeilong V2', '333', [
    ver(MAGNETIC[0]!, TE),
    ver(MAGNETIC[1]!, TE),
    ver('20-M Ball-Core + MagLev + UV', TEC),
    ver('20-M Ball-Core + MagLev + UV (18th Anniversary Edition)', TEC),
  ]),
  model('Moyu', 'SuperWeilong', '333', [ver('Magnetic', TE), ver('Magnetic + UV', TE)]),
  {
    ...model('Moyu', 'PB WR', '333', [
      ver('20-M Ball-Core + MagLev + UV', TEC),
      ver('Yiheng Wang Signature', TEC),
    ]),
    id: 'moyu-pb-wr',
  },
  model('Moyu', 'RS3 M V5', '333', [
    ver('Standard (Magnetic)', TE5),
    ver('Spring-Tension', TE5),
    ver('MagLev + Ball-Core + UV', [tension(5, 3), elasticity(5, 3), corner(5, 3)]),
  ]),
  model('Moyu', 'RS3 M V4', '333', family(TE5)),
  model('Moyu', 'RS3 M V3', '333', family(TE5)),
  model('Moyu', 'RS3 M V2', '333', family(TE5)),
  model('Moyu', 'RS3 M', '333', family(TE5)),
  model('Moyu', 'AoLong V2', '333', std(TE5)),
  model('Moyu', 'Huameng YS3M', '333', [ver('Standard', TE5), ver('Ball-Core + UV', TE5), ver('20-M Ball-Core + MagLev + UV', TEC5)]),
  model('Moyu', 'Weilong GTS3 M', '333', family(TE5)),
  // ---- 3x3: GAN ----
  model('GAN', 'Monster Go MG3', '333', std(T5)),
  model('GAN', '11 M Pro', '333', [
    ver('Standard', [...TEC, edge()]),
    ver('Frosted', [...TEC, edge()]),
  ]),
  model('GAN', '11 M', '333', std(TE)),
  model('GAN', '12 Maglev', '333', [ver('Standard', TEC), ver('UV', TEC), ver('Frosted', TEC)]),
  model('GAN', '12 ui', '333', std(TEC)),
  model('GAN', '13 Maglev', '333', [
    ver('Standard', TEE), ver('UV', TEE), ver('Frosted', TEE),
  ]),
  model('GAN', '13 M', '333', std(TEE)),
  model('GAN', '13 FTV', '333', std(TEE)),
  model('GAN', '356 X', '333', [
    ver('Standard', [tension(10, 5), elasticity(10, 5), corner(10, 5)]),
    ver('Numerical IPG', [tension(10, 5), elasticity(10, 5), corner(10, 5)]),
  ]),
  model('GAN', '356 XS', '333', std(TEC10)),
  model('GAN', '356 V2', '333', std(TE10)),
  model('GAN', '356 M', '333', std(TE10)),
  model('GAN', '356 R', '333', std(TE10)),
  model('GAN', 'V100', '333', [ver('Standard', TE), ver('Frosted', TE)]),
  model('GAN', 'Mirror', '333', std(TE)),
  model('GAN', '14 Maglev', '333', std([...TEC, edge()])),
  model('GAN', '15 Maglev', '333', [ver('Standard', TEE), ver('UV', TEE), ver('Frosted', TEE)]),
  model('GAN', '16', '333', [
    ver('Standard', [...TEC, centre()]), ver('UV Coated', [...TEC, centre()]),
  ]),
  model('GAN', '16 Max', '333', std([...TEC, centre()])),
  model('GAN', '16 ui', '333', std([...TEC, centre()])),
  model('GAN', '17 MagDrive', '333', [
    ver('MagDrive', [tension(12, 6), corner(3, 2), centre(6, 3)]),
    ver('MagDrive UV Coated', [tension(12, 6), corner(3, 2), centre(6, 3)]),
    ver('MagDrive Matte Jurassic Edition', [tension(12, 6), corner(3, 2), centre(6, 3)]),
  ]),
  model('GAN', '251 M Pro', '333', std(TE)),
  model('GAN', '251 M Leap', '333', std(TE)),
  model('GAN', '249 V2', '333', std(TE)),
  // ---- 3x3: QiYi / X-Man ----
  model('QiYi', 'Tornado', '333', [
    ver('Standard (Magnetic)', TE),
    ver('Magnetic + UV', TE),
    ver('20-M MagLev + UV', TEC),
  ]),
  model('QiYi', 'MS', '333', std(TE5)),
  model('QiYi', 'Valk 3 Power M', '333', [
    ver('Standard (Magnetic)', TE),
    ver('Magnetic + UV', TE),
    ver('20-M MagLev + UV', TEC),
  ]),
  model('QiYi', 'Valk 3 M', '333', family(TE5)),
  model('QiYi', 'Valk 3 Elite M', '333', family(TE5)),
  model('QiYi', 'Valk 3', '333', std(TE5)),
  model('QiYi', 'Warrior S', '333', std([tension(5, 3)])),
  model('QiYi', 'Thunderclap V3 M', '333', std(TE5)),
  model('X-Man', 'Tornado V1', '333', family(TE)),
  model('X-Man', 'Tornado V2 M', '333', std(TEC)),
  model('X-Man', 'Tornado V3', '333', std([...TEC, edge()])),
  model('X-Man', 'Volt V2', '333', std([...TEC, edge()])),
  model('X-Man', 'Volt V1', '333', std(TE)),
  // ---- 3x3: YJ / MF / DaYan / others ----
  model('YJ', 'MGC', '333', std([tension(5, 3), elasticity(5, 3), corner(5, 3)])),
  model('YJ', 'MGC V2', '333', std(TEC5)),
  model('YJ', 'Yulong V2 M', '333', std(TE)),
  model('YJ', 'Yulong V2', '333', std(TE5)),
  model('YJ', 'Zhilong Mini M', '333', std(TE5)),
  model('YJ', 'Zhilong M', '333', std(TE5)),
  model('YJ', 'Tianma X3', '333', std(TE5)),
  model('YJ', 'Tianma X3 M', '333', std(TE5)),
  model('MoFang JiaoShi', 'MF3RS3 M', '333', std(TE5)),
  model('MoFang JiaoShi', 'MF3RS3 V2 M', '333', std(TE5)),
  model('MoFang JiaoShi', 'Meilong 3M', '333', std([tension(5, 3)])),
  model('DaYan', 'Zhanchi Pro M', '333', std([tension(), elasticity(), corner(5, 3)])),
  model('DaYan', 'Zhanchi Pro', '333', std(TE5)),
  model('DaYan', 'Tengyun V3 M', '333', std(TE)),
  model('DaYan', 'Tengyun V2 M', '333', std(TE5)),
  model('DaYan', 'Guhong V4 M', '333', std(TE5)),
  model('DaYan', 'Guhong V3 M', '333', std(TE5)),
  model("Rubik's", 'Speed Cube', '333', std(TE5)),
  model("Rubik's", 'Official', '333', std([])),
  model('LanLan', 'Elite Speed Cube', '333', std(T5)),
  model('Cyclone Boys', 'Feiyue', '333', std(T5)),
  model('ShengShou', 'Mr. M', '333', std(TE5)),
  model('Diansheng', 'Galaxy M', '333', std(TE5)),
  model('Diansheng', 'Solar S3M', '333', std(TE5)),
  { ...model('GAN', 'Monster Go 3', '333', std([tension(5, 3)])), id: 'gans-monster-go-3' },
  // ---- 2x2 ----
  model('QiYi', 'MS 2x2 M', '222', std([tension(5, 3), corner(5, 3)])),
  model('Moyu', 'RS2M', '222', std([tension(5, 3)])),
  model('GAN', '251 v2 2x2', '222', std([tension(), corner()])),
  // ---- 4x4 ----
  model('Moyu', 'AoSu WR M', '444', std(TE)),
  model('Moyu', 'AoSu GTS M', '444', std(TE5)),
  model('Moyu', 'AoSu V2 M', '444', std(TE5)),
  model('Moyu', 'RS4 M', '444', std(T5)),
  model('GAN', '460 M', '444', std(TE)),
  model('GAN', '460 M Pro', '444', std(TE)),
  model('QiYi', 'MS 4x4 M', '444', std([tension(5, 3)])),
  model('QiYi', 'Valk 4 M', '444', std(T5)),
  // ---- 5x5 ----
  model('Moyu', 'AoChuang M', '555', std(TE)),
  model('Moyu', 'AoChuang V2 M', '555', std(TE5)),
  model('Moyu', 'AoChuang GTS M', '555', std(TE5)),
  model('Moyu', 'RS5 M', '555', std(T5)),
  model('QiYi', 'MS 5x5 M', '555', std(T5)),
  model('QiYi', 'Valk 5 M', '555', std(T5)),
  model('YJ', 'MGC 5x5 M', '555', std([tension(5, 3)])),
  // ---- 6x6 ----
  model('Moyu', 'AoShi WR M', '666', std(T5)),
  model('Moyu', 'AoShi GTS M', '666', std(T5)),
  model('QiYi', 'Valk 6 M', '666', std(T5)),
  // ---- 7x7 ----
  model('QiYi', 'Valk 7 M', '777', std(T5)),
  // ---- Pyraminx ----
  model('Moyu', 'Weilong Pyraminx', 'pyram', std([tension(5, 3)])),
  model('Moyu', 'Meilong Pyraminx', 'pyram', std(T5)),
  model('QiYi', 'QiMing Pyraminx', 'pyram', std([tension(5, 3)])),
  model('QiYi', 'MS Pyraminx', 'pyram', std(T5)),
  // ---- Megaminx ----
  model('Moyu', 'Meilong Megaminx', 'minx', std([tension(5, 3)])),
  model('Moyu', 'Aohun Megaminx', 'minx', std(T5)),
  model('GAN', 'Megaminx Maglev', 'minx', std(TE)),
  model('QiYi', 'MS Megaminx', 'minx', std(T5)),
  model('QiYi', 'Qiheng Megaminx', 'minx', std(T5)),
  // ---- Skewb ----
  model('Moyu', 'Weilong Skewb', 'skewb', std([tension(5, 3)])),
  model('QiYi', 'MS Skewb', 'skewb', std([tension(5, 3)])),
  // ---- Square-1 ----
  model('QiYi', 'MS Square-1', 'sq1', std([tension(5, 3)])),
  model('GAN', 'SQ-1', 'sq1', std(T5)),
  model('Moyu', 'Weilong Square-1', 'sq1', std([tension(5, 3), centre(5, 3)])),
  // ---- Clock ----
  model("Rubik's", 'Clock', 'clock', std([])),
];

export const findModel = (id: string): CubeModel | undefined => CATALOGUE.find((m) => m.id === id);

/** Case-insensitive search over brand + name; prefix matches (brand, name or full label) rank first. */
export function searchModels(query: string, event?: EventId): CubeModel[] {
  const q = query.trim().toLowerCase();
  const pool = event ? CATALOGUE.filter((m) => m.event === event) : [...CATALOGUE];
  if (!q) return pool;
  const ranked: { m: CubeModel; rank: number }[] = [];
  for (const m of pool) {
    const label = `${m.brand} ${m.name}`.toLowerCase();
    let rank = -1;
    if (label.startsWith(q)) rank = 0;
    else if (m.name.toLowerCase().startsWith(q)) rank = 1;
    else if (label.includes(q)) rank = 2;
    if (rank >= 0) ranked.push({ m, rank });
  }
  return ranked.sort((a, b) => a.rank - b.rank).map((r) => r.m);
}

/** Brands with models, sorted; for one event when given. */
export const brands = (event?: EventId): string[] =>
  [...new Set(CATALOGUE.filter((m) => !event || m.event === event).map((m) => m.brand))].sort((a, b) => a.localeCompare(b));

/** The models of one brand for one event, sorted by name. */
export const modelsFor = (brand: string, event: EventId): CubeModel[] =>
  CATALOGUE.filter((m) => m.brand === brand && m.event === event).sort((a, b) => a.name.localeCompare(b.name));

/** Brands for an event with their model counts. */
export const brandCounts = (event: EventId): { brand: string; count: number }[] =>
  brands(event).map((brand) => ({ brand, count: modelsFor(brand, event).length }));

/** Events that have catalogue models, with readable names, in a fixed order. */
const PUZZLE_ORDER: readonly [EventId, string][] = [
  ['333', '3x3x3'], ['222', '2x2x2'], ['444', '4x4x4'], ['555', '5x5x5'],
  ['666', '6x6x6'], ['777', '7x7x7'],
  ['pyram', 'Pyraminx'], ['minx', 'Megaminx'], ['skewb', 'Skewb'], ['sq1', 'Square-1'], ['clock', 'Clock'],
];
export const puzzles = (): { event: EventId; name: string }[] =>
  PUZZLE_ORDER.filter(([e]) => CATALOGUE.some((m) => m.event === e)).map(([event, name]) => ({ event, name }));

/** The puzzle to start the add-cube flow on: the current event if it has models, else 3x3x3. */
export const defaultPuzzle = (event: EventId): EventId => (puzzles().some((p) => p.event === event) ? event : '333');

/** Tolerant lube list: accepts the legacy single `lube` string and drops blanks; drops clamp to 1-99. */
export function normaliseLubes(raw: { lubes?: unknown; lube?: unknown }): CubeLube[] {
  const out: CubeLube[] = [];
  if (Array.isArray(raw.lubes)) {
    for (const l of raw.lubes) {
      const name = typeof l?.name === 'string' ? l.name.trim() : '';
      const d = Number(l?.drops);
      if (name) {
        const lubeId = typeof l?.lubeId === 'string' ? l.lubeId : undefined;
        out.push({ ...(lubeId !== undefined && { lubeId }), name, drops: Number.isFinite(d) ? Math.min(99, Math.max(1, Math.round(d))) : 1 });
      }
    }
  } else if (typeof raw.lube === 'string' && raw.lube.trim()) {
    out.push({ name: raw.lube.trim(), drops: 1 });
  }
  return out;
}

/**
 * The version of `model` closest to an old option-based setup (coating, magnets, edition, core,
 * maglev): the one whose label mentions the most of the chosen options, else the first.
 */
export function versionFromOptions(model: CubeModel, options: unknown): CubeVersion {
  const o = (options && typeof options === 'object' ? options : {}) as Record<string, unknown>;
  const wants: string[] = [];
  if (o.coating === 'uv') wants.push('uv');
  if (o.magnets === '20') wants.push('20-m');
  if (o.magnets === '8') wants.push('8-m');
  if (o.edition === 'anniversary') wants.push('anniversary');
  if (o.edition === 'yiheng') wants.push('yiheng');
  if (o.core === 'ball') wants.push('ball-core');
  if (o.core === 'maglev' || o.maglev === 'maglev') wants.push('maglev');
  if (o.finish === 'stickerless') wants.push('frosted');
  let best = model.versions[0]!;
  let bestScore = 0;
  for (const v of model.versions) {
    const label = v.label.toLowerCase();
    const score = wants.filter((w) => label.includes(w)).length;
    if (score > bestScore) { best = v; bestScore = score; }
  }
  return best;
}

/**
 * A setup in the current shape: legacy `lube` becomes `lubes`, legacy `options` become the closest
 * version of `model` (when given). Never throws on odd input.
 */
export function migrateSetup(raw: unknown, model?: CubeModel): CubeSetup {
  const r = (raw ?? {}) as { versionId?: unknown; options?: unknown; settings?: unknown; lubes?: unknown; lube?: unknown };
  const lubes = normaliseLubes(r);
  const versionId = typeof r.versionId === 'string'
    ? r.versionId
    : model && r.options !== undefined ? versionFromOptions(model, r.options).id : undefined;
  return {
    ...(versionId !== undefined && { versionId }),
    settings: (r.settings && typeof r.settings === 'object' ? r.settings : {}) as CubeSetup['settings'],
    ...(lubes.length > 0 && { lubes }),
  };
}

/** A cube row with legacy options and lube strings in its setup and log converted. */
export function migrateCube(c: CubeRow): CubeRow {
  const m = c.modelId ? findModel(c.modelId) : undefined;
  return {
    ...c,
    setup: migrateSetup(c.setup, m),
    log: (c.log ?? []).map((e) => ({ ...e, setup: migrateSetup(e.setup, m) })),
  };
}

const SHORT_LUBE = (name: string): string => name.split(/\s+/)[0]!;
/** "DNM-37 ×2, Martian ×3": lube names shortened to their first word. */
export const describeLubes = (lubes: readonly CubeLube[] | undefined): string =>
  (lubes ?? []).map((l) => `${SHORT_LUBE(l.name)} ×${l.drops}`).join(', ');

/** The version with this id, else the model's first. */
export const versionOf = (model: CubeModel, versionId: string | undefined): CubeVersion =>
  model.versions.find((v) => v.id === versionId) ?? model.versions[0]!;

export const visibleSettings = (model: CubeModel, versionId: string | undefined): readonly SettingSpec[] =>
  versionOf(model, versionId).settings;

export const defaultSetup = (model: CubeModel, versionId?: string): CubeSetup =>
  normaliseSetup(model, { versionId, settings: {} });

/** Valid version, settings of that version only: clamped to range, defaults for new ones, levels kept. */
export function normaliseSetup(model: CubeModel, setup: CubeSetup): CubeSetup {
  const version = versionOf(model, setup.versionId);
  const settings: Record<string, number> = {};
  for (const s of version.settings) {
    const v = setup.settings[s.key];
    settings[s.key] = typeof v === 'number' && Number.isFinite(v)
      ? Math.min(s.max, Math.max(s.min, Math.round(v)))
      : s.defaultValue;
  }
  const lubes = normaliseLubes(setup as { lubes?: unknown; lube?: unknown });
  return { versionId: version.id, settings, ...(lubes.length > 0 && { lubes }) };
}

const ABBREV: Record<string, string> = { tension: 'T', elasticity: 'E', cornerMagnets: 'C', edgeMagnets: 'M', centreMagnets: 'N' };

/** "20-M Ball-Core + MagLev + UV · T5 E3 C6 · DNM-37 ×2". The version is left out for single-version models. */
export function describeSetup(model: CubeModel, setup: CubeSetup): string {
  const parts: string[] = [];
  const legacy = (setup as { options?: unknown }).options;
  const version = setup.versionId === undefined && legacy !== undefined
    ? versionFromOptions(model, legacy)
    : versionOf(model, setup.versionId);
  if (model.versions.length > 1) parts.push(version.label.replace(' Edition', ''));
  const levels = version.settings
    .filter((s) => setup.settings[s.key] !== undefined)
    .map((s) => `${ABBREV[s.key] ?? s.key.charAt(0).toUpperCase()}${setup.settings[s.key]}`);
  if (levels.length) parts.push(levels.join(' '));
  const lubes = describeLubes(normaliseLubes(setup as { lubes?: unknown; lube?: unknown }));
  if (lubes) parts.push(lubes);
  return parts.join(' · ');
}
