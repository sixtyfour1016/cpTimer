/**
 * @cube/vision: video frame to `FrameObservation`, in plain TypeScript (no
 * native or WebAssembly dependencies), so the same code runs in the browser.
 */
import type { ObserveFn } from '@cube/contracts';
import { observe as observeImpl } from './observe.js';

export const observe: ObserveFn = observeImpl;
export { calibrate, calibrateFromFootage, clusterCentroids, observeDetailed, type ObserveDebug, type ObserveOptions } from './observe.js';
export { classify, defaultCalibration, rgbToLab, type Lab } from './colour.js';
