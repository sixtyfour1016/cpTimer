/**
 * Seven- and fourteen-segment display fonts, standing in for csTimer's
 * "digital LCD 1–5" timer fonts. csTimer's own font files cannot be shipped
 * (their licences forbid redistribution or allow personal use only), so these
 * are DSEG by Keshikan, under the SIL Open Font License 1.1.
 *
 * Registered with the FontFace API: the browser fetches a file only when a
 * timer is actually drawn in that font.
 */
import dseg7Bold from 'dseg/fonts/DSEG7-Classic/DSEG7Classic-Bold.woff2?url';
import dseg7Italic from 'dseg/fonts/DSEG7-Classic/DSEG7Classic-Italic.woff2?url';
import dseg7Mini from 'dseg/fonts/DSEG7-Classic-MINI/DSEG7ClassicMini-Regular.woff2?url';
import dseg7Modern from 'dseg/fonts/DSEG7-Modern/DSEG7Modern-Regular.woff2?url';
import dseg14 from 'dseg/fonts/DSEG14-Classic/DSEG14Classic-Regular.woff2?url';

const FACES: [family: string, url: string, style?: string][] = [
  ['DSEG7 Classic Bold', dseg7Bold],
  ['DSEG7 Classic Italic', dseg7Italic, 'italic'],
  ['DSEG7 Classic Mini', dseg7Mini],
  ['DSEG7 Modern', dseg7Modern],
  ['DSEG14 Classic', dseg14],
];

export function registerLcdFonts(): void {
  if (typeof FontFace === 'undefined') return;
  for (const [family, url, style] of FACES) {
    document.fonts.add(new FontFace(family, `url(${url}) format('woff2')`, { style: style ?? 'normal', display: 'swap' }));
  }
}
