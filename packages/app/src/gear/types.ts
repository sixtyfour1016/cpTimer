/**
 * Cube gear: a catalogue of cube models, each with its real versions
 * and the settings each version lets you adjust, plus the user's own cubes.
 */
import type { EventId } from '@cube/timer';

/** A level the user can adjust (tension, elasticity, corner magnets). */
export interface SettingSpec {
  key: string;
  label: string;
  /** Inclusive range of levels, in whole steps. */
  min: number;
  max: number;
  defaultValue: number;
  /** What the low and high ends feel like, e.g. "loose" and "tight". */
  lowLabel?: string;
  highLabel?: string;
}

/** One real product of a model, e.g. "20-M Ball-Core + MagLev + UV", with the settings that build has. */
export interface CubeVersion {
  id: string;
  label: string;
  settings: readonly SettingSpec[];
}

export interface CubeModel {
  id: string;
  brand: string;
  name: string;
  event: EventId;
  /** At least one; a model with a single build has one version named "Standard". */
  versions: readonly CubeVersion[];
}

/**
 * One lube on a cube. `lubeId` points at the user's lube list; `name` is a snapshot of its label so
 * history still reads after the lube is renamed or deleted. `lubeId` is only absent on legacy
 * entries that have not been migrated yet.
 */
export interface CubeLube {
  lubeId?: string;
  name: string;
  drops: number;
}

export type LubeKind = 'silicone' | 'oil' | 'grease' | 'water-based' | 'other';

/** A lube product in the catalogue. */
export interface LubeModel {
  id: string;
  brand: string;
  name: string;
  kind: LubeKind;
  /** e.g. "37", "5 wt", "light". */
  viscosity?: string;
  notes?: string;
}

/** A lube the user owns. `modelId` is null for a lube that is not in the catalogue. */
export interface LubeRow {
  id: string;
  modelId: string | null;
  /** The user's label, e.g. "Half-used DNM-37". */
  name: string;
  brand?: string;
  kind?: LubeKind;
  viscosity?: string;
  notes?: string;
  archived?: boolean;
  createdAt: number;
}

/** The state of a cube at one moment. Stored on every solve so later edits never rewrite history. */
export interface CubeSetup {
  /** The model's version; absent for cubes without a model. */
  versionId?: string;
  settings: Readonly<Record<string, number>>;
  /** Lubes on the cube, each with the number of drops. */
  lubes?: readonly CubeLube[];
}

export type SetupChange = 'settings' | 'lube' | 'clean' | 'repair' | 'magnets' | 'note';

/** One dated entry in a cube's log. */
export interface SetupEntry {
  at: number;
  kind: SetupChange;
  note: string;
  /** The setup after this change. */
  setup: CubeSetup;
}

/** A cube the user owns. `modelId` is null for a cube that is not in the catalogue. */
export interface CubeRow {
  id: string;
  modelId: string | null;
  /** The user's name for it, e.g. "Main 3x3". */
  name: string;
  /** Used when `modelId` is null; otherwise taken from the model. */
  brand?: string;
  event: EventId;
  setup: CubeSetup;
  log: SetupEntry[];
  notes?: string;
  archived?: boolean;
  createdAt: number;
}
