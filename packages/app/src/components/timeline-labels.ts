/** Approximate width of one character of the 10px timeline label font, plus padding. */
const CHAR_PX = 5.6;
const PAD_PX = 6;

/** A shorter form of a step label: "2nd pair" -> "2nd", "2nd + 3rd pair" -> "2+3". */
export function shortStepLabel(label: string): string {
  const pair = /^(.*) pair$/.exec(label);
  if (!pair) return label;
  const parts = pair[1]!.split(' + ').map((p) => p.replace(/\D+$/, ''));
  return parts.length > 1 ? parts.join('+') : pair[1]!;
}

/**
 * The text to print inside a timeline segment `widthPx` wide: the full label
 * if it fits, else the short form, else nothing (the segment's tooltip and
 * the hover card still name it). Labels never exceed their segment, so
 * neighbours cannot overlap.
 */
export function fitLabel(label: string, widthPx: number): string {
  const fits = (s: string) => s.length * CHAR_PX + PAD_PX <= widthPx;
  if (fits(label)) return label;
  const short = shortStepLabel(label);
  return fits(short) ? short : '';
}
