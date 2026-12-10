/**
 * Per-panel options, in the spirit of KDE Plasma's "Configure…" on a widget.
 *
 * Each configurable panel has a typed options object, a list of declarative
 * fields (so one generic form renders every panel's settings), and a
 * `normalise` that turns anything stored, old or hand-edited into valid
 * options. Everything is pure, so it is unit-tested without a browser.
 *
 * To add an option: add it to the panel's options type, its defaults and its
 * field list, then read it where the panel renders. Nothing else changes.
 */

import { FONTS } from '../theme/themes.js';
import type { PanelId } from './model.js';

// ---- the options of each panel ------------------------------------------------------

/** Rows the statistics panel can show, in the order the user picks. */
export const STAT_ROWS = ['mo3', 'ao5', 'ao12', 'ao25', 'ao50', 'ao100', 'ao1000'] as const;
export type StatRow = (typeof STAT_ROWS)[number];

export interface StatsOptions {
  /** Headline cards above the table (each is a current/best pair). */
  cards: Array<'single' | StatRow>;
  /** Rows of the table: the single (latest and best) and averages. */
  rows: Array<'single' | StatRow>;
  showOutlook: boolean;
  showFooter: boolean;
}

/** How many of the latest solves the trend chart draws; 0 = all of them. */
export const TREND_WINDOWS = [50, 100, 300, 1000, 0] as const;
export type TrendWindow = (typeof TREND_WINDOWS)[number];
export const DOT_SIZES = ['small', 'medium', 'large'] as const;
export type DotSize = (typeof DOT_SIZES)[number];

export interface TrendOptions {
  window: TrendWindow;
  singles: boolean;
  ao5: boolean;
  ao12: boolean;
  ao100: boolean;
  dotSize: DotSize;
}

export const BUCKETS = ['auto', '250', '500', '1000', '5000'] as const;
export type Bucket = (typeof BUCKETS)[number];

export interface HistogramOptions {
  /** Bucket width in milliseconds, or 'auto'. */
  bucket: Bucket;
}

export const DENSITIES = ['compact', 'comfortable'] as const;
export type Density = (typeof DENSITIES)[number];

/** What one of the times list's two average columns shows (csTimer's stat1/stat2), or nothing. */
export const LIST_COLUMNS = ['none', ...STAT_ROWS] as const;
export type ListColumn = (typeof LIST_COLUMNS)[number];

export interface TimesOptions {
  density: Density;
  /** csTimer's solve number column (a * marks a solve with a comment). */
  showIndex: boolean;
  column1: ListColumn;
  column2: ListColumn;
  showCube: boolean;
  /** Newest first (the default) or oldest first. */
  newestFirst: boolean;
  /** csTimer's "solve: n/n · mean" line above the list. */
  showSummary: boolean;
  /** Adds the sum of all times to that line (csTimer's statssum). */
  showSum: boolean;
}

export const PREVIEW_MODES = ['3D', '2D'] as const;
export type PreviewViewMode = (typeof PREVIEW_MODES)[number];

export interface PreviewOptions {
  /** The scramble preview panel's view. */
  mode: PreviewViewMode;
  /** 3D only: tilt with the real cube, from the camera, while the scramble check runs. */
  follow: boolean;
}

export const RUNNING_DISPLAYS = ['full', 'tenths', 'seconds', 'label', 'hidden'] as const;
export type RunningMode = (typeof RUNNING_DISPLAYS)[number];
/** 'theme', or the id of one of the fonts in themes.ts. */
export const TIMER_FONTS: readonly string[] = ['theme', ...FONTS.map((f) => f.id)];
export type TimerFont = string;
export const TIMER_SIZES = [0.6, 0.8, 1, 1.2, 1.5, 2] as const;
export type TimerSize = (typeof TIMER_SIZES)[number];
export const DIFF_STYLES = ['redgreen', 'greenred', 'plain', 'none'] as const;
export type DiffStyle = (typeof DIFF_STYLES)[number];

/** The timer panel: what it shows and how (csTimer's timeU, smallADP, showAvg, showDiff, font and size). */
export interface TimerOptions {
  running: RunningMode;
  /** 'theme' follows Appearance (and the theme's own font). */
  font: TimerFont;
  /** Times the Appearance timer size. */
  size: TimerSize;
  smallDecimals: boolean;
  /** The times list's two averages, under the clock. */
  showAverages: boolean;
  /** The difference to the previous solve, coloured red when slower and green when faster (or the reverse, or plain). */
  showDiff: DiffStyle;
  showHint: boolean;
}

export const CLOCK_STYLES = ['digital', 'analog'] as const;
export type ClockStyle = (typeof CLOCK_STYLES)[number];
export const CLOCK_HOURS = ['24', '12'] as const;

/** The clock panel: the time of day. */
export interface ClockOptions {
  style: ClockStyle;
  seconds: boolean;
  /** 24-hour or 12-hour digits (digital only). */
  hours: (typeof CLOCK_HOURS)[number];
  showDate: boolean;
  /** Same choices as the timer's font (digital only). */
  font: TimerFont;
}

export interface PanelOptionsMap {
  timer: TimerOptions;
  stats: StatsOptions;
  trend: TrendOptions;
  histogram: HistogramOptions;
  times: TimesOptions;
  preview: PreviewOptions;
  clock: ClockOptions;
  camera: { followCube: boolean; checkScramble: boolean; reconstruct: boolean };
}
export type ConfigurablePanel = keyof PanelOptionsMap;
export const CONFIGURABLE: readonly ConfigurablePanel[] = ['timer', 'stats', 'times', 'trend', 'histogram', 'preview', 'clock', 'camera'];

/** What is stored in settings: every key optional, nothing trusted. */
export type StoredPanelOptions = { [K in ConfigurablePanel]?: unknown };

export const isConfigurable = (id: PanelId): id is ConfigurablePanel => (CONFIGURABLE as readonly string[]).includes(id);

// ---- defaults -----------------------------------------------------------------------

export const DEFAULT_PANEL_OPTIONS: PanelOptionsMap = {
  // csTimer's defaults: 0.1 s updates, small digits after the point, the average and difference labels on.
  timer: { running: 'tenths', font: 'theme', size: 1, smallDecimals: true, showAverages: true, showDiff: 'redgreen', showHint: true },
  // csTimer's summary table: no headline cards; time, mo3, ao5, ao12 and ao100 with current and best.
  // The solve count and mean sit above the times list, as in csTimer, so the footer starts off.
  stats: { cards: [], rows: ['single', 'mo3', 'ao5', 'ao12', 'ao100'], showOutlook: false, showFooter: false },
  trend: { window: 300, singles: true, ao5: true, ao12: true, ao100: false, dotSize: 'medium' },
  histogram: { bucket: 'auto' },
  times: {
    density: 'compact',
    showIndex: true,
    column1: 'ao5',
    column2: 'ao12',
    showCube: false,
    newestFirst: true,
    showSummary: true,
    showSum: false,
  },
  preview: { mode: '2D', follow: true },
  camera: { followCube: false, checkScramble: false, reconstruct: true },
  clock: { style: 'digital', seconds: true, hours: '24', showDate: false, font: 'theme' },
};

// ---- normalising --------------------------------------------------------------------

const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);
const oneOf = <T extends string | number>(v: unknown, allowed: readonly T[], fallback: T): T =>
  allowed.includes(v as T) ? (v as T) : fallback;
/** Keeps the allowed entries, once each, in the stored order; falls back when the result would be empty and `allowEmpty` is off. */
const pickList = <T extends string>(v: unknown, allowed: readonly T[], fallback: readonly T[], allowEmpty = true): T[] => {
  if (!Array.isArray(v)) return [...fallback];
  const out = v.filter((x, i): x is T => allowed.includes(x as T) && v.indexOf(x) === i);
  return out.length === 0 && !allowEmpty ? [...fallback] : out;
};
const record = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {});

const NORMALISERS: { [K in ConfigurablePanel]: (stored: unknown) => PanelOptionsMap[K] } = {
  camera: (s) => {
    const r = record(s), d = DEFAULT_PANEL_OPTIONS.camera;
    return { followCube: bool(r.followCube, d.followCube), checkScramble: bool(r.checkScramble, d.checkScramble), reconstruct: bool(r.reconstruct, d.reconstruct) };
  },
  timer: (s) => {
    const d = DEFAULT_PANEL_OPTIONS.timer;
    const o = record(s);
    return {
      running: oneOf(o.running, RUNNING_DISPLAYS, d.running),
      font: oneOf(o.font, TIMER_FONTS, d.font),
      size: oneOf(o.size, TIMER_SIZES, d.size),
      smallDecimals: bool(o.smallDecimals, d.smallDecimals),
      showAverages: bool(o.showAverages, d.showAverages),
      showDiff: oneOf(o.showDiff, DIFF_STYLES, d.showDiff),
      showHint: bool(o.showHint, d.showHint),
    };
  },
  stats: (s) => {
    const d = DEFAULT_PANEL_OPTIONS.stats;
    const o = record(s);
    return {
      cards: pickList(o.cards, ['single', ...STAT_ROWS] as const, d.cards),
      rows: pickList(o.rows, ['single', ...STAT_ROWS] as const, d.rows),
      showOutlook: bool(o.showOutlook, d.showOutlook),
      showFooter: bool(o.showFooter, d.showFooter),
    };
  },
  trend: (s) => {
    const d = DEFAULT_PANEL_OPTIONS.trend;
    const o = record(s);
    return {
      window: oneOf(o.window, TREND_WINDOWS, d.window),
      singles: bool(o.singles, d.singles),
      ao5: bool(o.ao5, d.ao5),
      ao12: bool(o.ao12, d.ao12),
      ao100: bool(o.ao100, d.ao100),
      dotSize: oneOf(o.dotSize, DOT_SIZES, d.dotSize),
    };
  },
  histogram: (s) => ({ bucket: oneOf(record(s).bucket, BUCKETS, DEFAULT_PANEL_OPTIONS.histogram.bucket) }),
  times: (s) => {
    const d = DEFAULT_PANEL_OPTIONS.times;
    const o = record(s);
    return {
      density: oneOf(o.density, DENSITIES, d.density),
      showIndex: bool(o.showIndex, d.showIndex),
      // Older settings had showAo5 / showAo12 switches: off becomes an empty column.
      column1: oneOf(o.column1, LIST_COLUMNS, o.showAo5 === false ? 'none' : d.column1),
      column2: oneOf(o.column2, LIST_COLUMNS, o.showAo12 === false ? 'none' : d.column2),
      showCube: bool(o.showCube, d.showCube),
      newestFirst: bool(o.newestFirst, d.newestFirst),
      showSummary: bool(o.showSummary, d.showSummary),
      showSum: bool(o.showSum, d.showSum),
    };
  },
  preview: (s) => ({
    mode: oneOf(record(s).mode, PREVIEW_MODES, DEFAULT_PANEL_OPTIONS.preview.mode),
    follow: bool(record(s).follow, DEFAULT_PANEL_OPTIONS.preview.follow),
  }),
  clock: (s) => {
    const d = DEFAULT_PANEL_OPTIONS.clock;
    const o = record(s);
    return {
      style: oneOf(o.style, CLOCK_STYLES, d.style),
      seconds: bool(o.seconds, d.seconds),
      hours: oneOf(o.hours, CLOCK_HOURS, d.hours),
      showDate: bool(o.showDate, d.showDate),
      font: oneOf(o.font, TIMER_FONTS, d.font),
    };
  },
};

/**
 * Stored options where the preview's mode falls back to the older global
 * `settings.preview` when the panel has no valid mode of its own yet.
 */
export function withPreviewFallback(stored: StoredPanelOptions | undefined, fallback: PreviewViewMode): StoredPanelOptions {
  const own = record(stored?.preview).mode;
  return (PREVIEW_MODES as readonly unknown[]).includes(own) ? (stored ?? {}) : { ...stored, preview: { mode: fallback } };
}

/**
 * Stored options where the timer's "while running" falls back to the older
 * global `settings.runningDisplay` until the panel has a choice of its own.
 */
export function withRunningFallback(stored: StoredPanelOptions | undefined, fallback: RunningMode): StoredPanelOptions {
  const own = record(stored?.timer).running;
  return (RUNNING_DISPLAYS as readonly unknown[]).includes(own) ? (stored ?? {}) : { ...stored, timer: { ...record(stored?.timer), running: fallback } };
}

/** Stored options with every legacy global setting filled in where a panel has no choice of its own yet. */
export const withLegacyFallbacks = (
  stored: StoredPanelOptions | undefined,
  legacy: { preview: PreviewViewMode; runningDisplay: RunningMode; scrambleCheck?: boolean; videoReconstruct?: boolean },
): StoredPanelOptions => {
  const mapped = withRunningFallback(withPreviewFallback(stored, legacy.preview), legacy.runningDisplay);
  if (legacy.scrambleCheck === undefined && legacy.videoReconstruct === undefined) return mapped;
  return { ...mapped, camera: { checkScramble: legacy.scrambleCheck, reconstruct: legacy.videoReconstruct, ...record(mapped.camera) } };
};

/** Valid options for one panel from whatever is stored (missing, partial or garbage). */
export function optionsFor<K extends ConfigurablePanel>(id: K, stored: StoredPanelOptions | undefined): PanelOptionsMap[K] {
  return NORMALISERS[id](stored?.[id]) as PanelOptionsMap[K];
}

/** The stored map with one panel's options replaced (the rest untouched). */
export function withOptions<K extends ConfigurablePanel>(
  stored: StoredPanelOptions | undefined,
  id: K,
  options: PanelOptionsMap[K],
): StoredPanelOptions {
  return { ...stored, [id]: NORMALISERS[id](options) };
}

/** One panel back to its defaults. */
export function resetOptions(stored: StoredPanelOptions | undefined, id: ConfigurablePanel): StoredPanelOptions {
  const { [id]: _dropped, ...rest } = stored ?? {};
  return rest;
}

// ---- declarative fields: one generic form renders every panel -----------------------------

export type Field<T> =
  | { kind: 'toggle'; key: keyof T & string; label: string; hint?: string }
  | {
      kind: 'choice';
      key: keyof T & string;
      label: string;
      choices: ReadonlyArray<{ value: string | number; label: string; group?: string; font?: string }>;
    }
  /** An ordered subset of `choices` (checked ones, in the stored order). */
  | { kind: 'multi'; key: keyof T & string; label: string; choices: ReadonlyArray<{ value: string; label: string }> };

const labelled = <T extends string>(values: readonly T[]) => values.map((v) => ({ value: v, label: v }));

const FONT_CHOICES = [
  { value: 'theme', label: 'Same as the theme' },
  ...FONTS.map((f) => ({ value: f.id, label: f.name, group: f.group ?? 'Fonts', font: f.stack })),
];

export const PANEL_FIELDS: { [K in ConfigurablePanel]: ReadonlyArray<Field<PanelOptionsMap[K]>> } = {
  camera: [
    { kind: 'toggle', key: 'followCube', label: 'Follow cube (zoom the live preview)' },
    { kind: 'toggle', key: 'checkScramble', label: 'Check scramble (3×3)' },
    { kind: 'toggle', key: 'reconstruct', label: 'Reconstruct filmed solves (3×3)' },
  ],
  timer: [
    {
      kind: 'choice',
      key: 'running',
      label: 'While running show',
      choices: [
        { value: 'full', label: 'Time (12.34)' },
        { value: 'tenths', label: 'Tenths (12.3)' },
        { value: 'seconds', label: 'Seconds (12)' },
        { value: 'label', label: '“solving”' },
        { value: 'hidden', label: 'Nothing' },
      ],
    },
    { kind: 'choice', key: 'font', label: 'Font', choices: FONT_CHOICES },
    { kind: 'choice', key: 'size', label: 'Size', choices: TIMER_SIZES.map((n) => ({ value: n, label: `${Math.round(n * 100)}%` })) },
    { kind: 'toggle', key: 'smallDecimals', label: 'Smaller digits after the decimal point' },
    { kind: 'toggle', key: 'showAverages', label: 'Averages under the time (the times list columns)' },
    {
      kind: 'choice',
      key: 'showDiff',
      label: 'Difference to the previous solve',
      choices: [
        { value: 'redgreen', label: 'Slower red, faster green' },
        { value: 'greenred', label: 'Slower green, faster red' },
        { value: 'plain', label: 'Plain' },
        { value: 'none', label: 'Off' },
      ],
    },
    { kind: 'toggle', key: 'showHint', label: '“Hold space” hint' },
  ],
  stats: [
    { kind: 'multi', key: 'cards', label: 'Headline cards', choices: [{ value: 'single', label: 'single' }, ...labelled(STAT_ROWS)] },
    { kind: 'multi', key: 'rows', label: 'Table rows', choices: [{ value: 'single', label: 'single' }, ...labelled(STAT_ROWS)] },
    { kind: 'toggle', key: 'showOutlook', label: 'Show best and worst possible ao5 (BPA / WPA) and target' },
    { kind: 'toggle', key: 'showFooter', label: 'Mean, median and spread' },
  ],
  trend: [
    {
      kind: 'choice',
      key: 'window',
      label: 'Solves shown',
      choices: TREND_WINDOWS.map((w) => ({ value: w, label: w === 0 ? 'All' : `Last ${w}` })),
    },
    { kind: 'toggle', key: 'singles', label: 'Single solves (dots)' },
    { kind: 'toggle', key: 'ao5', label: 'ao5 line' },
    { kind: 'toggle', key: 'ao12', label: 'ao12 line' },
    { kind: 'toggle', key: 'ao100', label: 'ao100 line' },
    { kind: 'choice', key: 'dotSize', label: 'Dot size', choices: labelled(DOT_SIZES) },
  ],
  histogram: [
    {
      kind: 'choice',
      key: 'bucket',
      label: 'Bucket width',
      choices: BUCKETS.map((b) => ({ value: b, label: b === 'auto' ? 'Automatic' : `${Number(b) / 1000}s` })),
    },
  ],
  times: [
    { kind: 'choice', key: 'density', label: 'Row spacing', choices: labelled(DENSITIES) },
    { kind: 'toggle', key: 'newestFirst', label: 'Newest first' },
    { kind: 'toggle', key: 'showIndex', label: 'Solve number column' },
    { kind: 'choice', key: 'column1', label: 'First average column', choices: LIST_COLUMNS.map((c) => ({ value: c, label: c === 'none' ? 'None' : c })) },
    { kind: 'choice', key: 'column2', label: 'Second average column', choices: LIST_COLUMNS.map((c) => ({ value: c, label: c === 'none' ? 'None' : c })) },
    { kind: 'toggle', key: 'showCube', label: 'Cube name' },
    { kind: 'toggle', key: 'showSummary', label: 'Solve count and mean above the list' },
    { kind: 'toggle', key: 'showSum', label: 'Sum of all times on that line' },
  ],
  preview: [
    { kind: 'choice', key: 'mode', label: 'View', choices: PREVIEW_MODES.map((m) => ({ value: m, label: m })) },
    { kind: 'toggle', key: 'follow', label: 'Tilt with my cube (3D, camera and scramble check on)' },
  ],
  clock: [
    { kind: 'choice', key: 'style', label: 'Style', choices: [{ value: 'digital', label: 'Digital' }, { value: 'analog', label: 'Analog' }] },
    { kind: 'toggle', key: 'seconds', label: 'Seconds' },
    { kind: 'choice', key: 'hours', label: 'Hours (digital)', choices: [{ value: '24', label: '24-hour' }, { value: '12', label: '12-hour' }] },
    { kind: 'choice', key: 'font', label: 'Font (digital)', choices: FONT_CHOICES },
    { kind: 'toggle', key: 'showDate', label: 'Date' },
  ],
};

/** The panel-name for the settings title ("Configure Trend chart"). */
export const optionsTitle = (name: string) => `Configure ${name}`;
