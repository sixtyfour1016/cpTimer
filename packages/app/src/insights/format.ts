/** Small formatters shared by the insights components. */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** One style everywhere: "Sep 12, 2022", or "Sep 12" when short. Fixed names, so no locale writes "Sept". */
export const dateOf = (t: number, long = true): string => {
  const d = new Date(t);
  return `${MONTHS[d.getMonth()]} ${d.getDate()}${long ? `, ${d.getFullYear()}` : ''}`;
};

/** "Sep 2022". */
export const monthOf = (t: number): string => {
  const d = new Date(t);
  return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
};

/** "4 h 12 min", "38 min", "2 min 10 s". */
export function duration(ms: number): string {
  const s = Math.round(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h} h ${m} min`;
  if (m > 0) return h === 0 && m < 5 ? `${m} min ${s % 60} s` : `${m} min`;
  return `${s} s`;
}

/** "today", "yesterday", "5 days ago", "3 months ago". */
export function ago(t: number, now: number): string {
  const d = Math.floor((now - t) / 86_400_000);
  if (d <= 0) return 'today';
  if (d === 1) return 'yesterday';
  if (d < 60) return `${d} days ago`;
  return `${Math.round(d / 30)} months ago`;
}

export const initials = (name: string): string =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('') || '?';
