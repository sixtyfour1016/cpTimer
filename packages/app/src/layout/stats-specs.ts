import { ao, mo, type AverageSpec } from '@cube/timer';
import { STAT_ROWS, type StatsOptions } from './panel-options.js';

/** The averages the statistics panel needs: its table rows and any average headline cards, in the usual order. */
export function statsSpecs(options: Pick<StatsOptions, 'rows' | 'cards'>): AverageSpec[] {
  const wanted = new Set<string>([...options.rows, ...options.cards].filter((c) => c !== 'single'));
  return STAT_ROWS.filter((label) => wanted.has(label)).map((label) => {
    const n = Number(label.slice(2));
    return label.startsWith('mo') ? mo(n) : ao(n);
  });
}
