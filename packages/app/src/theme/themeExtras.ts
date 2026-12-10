/**
 * The parts of a global theme beyond colours and fonts, after KDE Plasma's
 * look-and-feel packages: the cube's colours, the wallpaper, a sound theme,
 * the panel layout and the panels' options. Each is optional; whatever is
 * missing or invalid is dropped (never the whole theme), and every value is
 * re-checked by the same normaliser the settings use.
 */
import { normaliseCube, type CubeAppearance } from '../cube/appearance.js';
import { PANEL_IDS, isLayoutTree, type FixedPanelId, type LayoutTree } from '../layout/model.js';
import { CONFIGURABLE, optionsFor, type StoredPanelOptions } from '../layout/panel-options.js';
import { SOUND_THEMES } from '../sound/sounds.js';
import { normaliseWallpaper, type Wallpaper } from '../wallpaper/model.js';

export interface ThemeExtras {
  cube?: CubeAppearance;
  /** Never a picture: an uploaded image stays on the device it was uploaded on. */
  wallpaper?: Wallpaper;
  sounds?: { theme: string; enabled: boolean };
  /** The arrangement (null = the default one for these panels) and which panels are on. */
  layout?: { tree: LayoutTree | null; panels: FixedPanelId[] };
  panelOptions?: StoredPanelOptions;
}

const record = (v: unknown): Record<string, unknown> | null => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

/** The valid extras in `raw`; undefined when there are none. */
export function parseExtras(raw: unknown): ThemeExtras | undefined {
  const r = record(raw);
  if (!r) return undefined;
  const out: ThemeExtras = {};
  if (record(r.cube)) out.cube = normaliseCube(r.cube);
  if (record(r.wallpaper)) {
    const { image: _image, ...w } = normaliseWallpaper(r.wallpaper);
    if (w.kind !== 'image') out.wallpaper = w;
  }
  const s = record(r.sounds);
  if (s && typeof s.theme === 'string' && SOUND_THEMES.some((t) => t.id === s.theme)) out.sounds = { theme: s.theme, enabled: s.enabled !== false };
  const l = record(r.layout);
  if (l && Array.isArray(l.panels)) {
    const panels = PANEL_IDS.filter((id) => (l.panels as unknown[]).includes(id));
    if (!panels.includes('timer')) panels.unshift('timer');
    out.layout = { tree: isLayoutTree(l.tree) ? (l.tree as LayoutTree) : null, panels };
  }
  const o = record(r.panelOptions);
  if (o) {
    const options: StoredPanelOptions = {};
    for (const id of CONFIGURABLE) if (record(o[id])) options[id] = optionsFor(id, o as StoredPanelOptions);
    if (Object.keys(options).length) out.panelOptions = options;
  }
  return Object.keys(out).length ? out : undefined;
}
