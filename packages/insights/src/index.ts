/**
 * @cube/insights: a player profile from a list of solves. Pure functions,
 * no storage, no clock (the caller passes `now`), no DOM.
 */
export * from './types.js';
export * from './overview.js';
export * from './progress.js';
export * from './timeOfDay.js';
export * from './phases.js';
export * from './reference.js';
export * from './written.js';
export * from './profile.js';
export { seconds, percent, percentFine, deltaLabel } from './util.js';
