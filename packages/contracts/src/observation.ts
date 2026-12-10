/**
 * What the vision stage reports for one video frame. Vision knows nothing about
 * the cube's state or move history: it only says which colours it sees on which
 * camera-relative side of the cube. Mapping those readings onto facelets is the
 * decoder's job, because it depends on the cube's (hypothesised) orientation.
 */
import type { ColorLabel } from './cube.js';

/**
 * Sides of the cube relative to the camera. 'front' faces the camera, 'up'
 * faces the top of the image. Grid orientation matches the Kociemba net in
 * cube.ts with the cube's current camera-facing sides playing U/R/F/D/L/B:
 * 'up' is read with 'back' at row 0; 'front', 'right', 'left', 'back' are read
 * with 'up' at row 0; 'down' is read with 'front' at row 0.
 */
export type ViewSide = 'up' | 'down' | 'front' | 'back' | 'left' | 'right';

export interface StickerReading {
  /** Best guess, or null when the sticker is hidden (fingers, angle, blur). */
  color: ColorLabel | null;
  /** 0..1 confidence in `color`. */
  confidence: number;
  /** Optional full distribution over colours, summing to about 1. */
  probs?: Partial<Record<ColorLabel, number>>;
}

export interface SideReading {
  side: ViewSide;
  /** Exactly 9 readings, row-major in the orientation documented on ViewSide. */
  stickers: StickerReading[];
  /** Visible projected area relative to the largest visible side in this frame (0..1). */
  view?: number;
}

/** Camera-relative rotation axes: x = image right, y = image up, z = towards camera. */
export type CameraAxis = 'x' | 'y' | 'z';

/** A layer turn suggested by motion between frames, before the decoder interprets it. */
export interface MotionCue {
  axis: CameraAxis;
  /** Which slabs along the axis move: 'neg' is the -axis side. All three = whole-cube rotation. */
  layers: Array<'neg' | 'mid' | 'pos'>;
  /** +1 = counter-clockwise looking from +axis towards the origin (right-hand rule). */
  direction: 1 | -1;
  /** Estimated angle turned so far, degrees. */
  angleDeg: number;
  confidence: number;
}

export interface FrameObservation {
  frame: number;
  tMs: number;
  cubeFound: boolean;
  /** Pixel box [x, y, width, height] of the cube in the frame. */
  bbox?: [number, number, number, number];
  /** Usually 1 to 3 visible sides. */
  sides: SideReading[];
  motion?: MotionCue[];
  /** True when a layer is visibly mid-turn, so sticker grids may be unreliable. */
  midTurn?: boolean;
}

/** Per-user colour calibration produced by the setup wizard. */
export interface Calibration {
  /** Mean colour of each sticker colour in the camera's colour space, e.g. Lab. */
  centroids: Record<ColorLabel, [number, number, number]>;
  space: 'lab' | 'hsv' | 'rgb';
}
