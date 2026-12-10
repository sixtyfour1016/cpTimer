/** Optional first-party features retained in the MVP. */
export type FeatureId =
  | 'camera';

export interface FeatureDef {
  id: FeatureId;
  name: string;
  description: string;
  defaultOn: boolean;
}

export const FEATURES: readonly FeatureDef[] = [
  {
    id: 'camera',
    name: 'Camera',
    description:
      'Films every solve from inspection to a moment after you stop, and keeps the clip with the solve to watch back frame by frame. Videos stay on this device.',
    defaultOn: false,
  },
];

export type FeatureFlags = Record<FeatureId, boolean>;

export const DEFAULT_FEATURES = Object.fromEntries(FEATURES.map((f) => [f.id, f.defaultOn])) as FeatureFlags;
