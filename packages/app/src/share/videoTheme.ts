import { FONTS, themeById, readableOn, withTheme, type ThemeColors } from '../theme/themes.js';
import type { Settings } from '../data/settings.js';
import { normaliseCube } from '../cube/appearance.js';
const rgb = (hex: string): number[] => {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map(c => c+c).join('') : h;
  if (!/^[\da-f]{6}$/i.test(full)) throw new Error(`Unsupported export colour: ${hex}`);
  return [0,2,4].map(i => parseInt(full.slice(i,i+2),16));
};
const luminance = (c: number[]) => c.map(v => v/255).map(v => v<=.04045 ? v/12.92 : ((v+.055)/1.055)**2.4).reduce((s,v,i) => s+v*[.2126,.7152,.0722][i]!,0);
export function contrastOver(ink: string, panel: string, opacity: number, backdrop: string): number {
  const bg = rgb(panel), back = rgb(backdrop);
  const a = luminance(rgb(ink)), b = luminance(bg.map((v,i) => v*opacity+back[i]!*(1-opacity)));
  return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
}
const passes = (ink: string, bg: string, opacity: number) => ['#000000','#ffffff'].every(back => contrastOver(ink,bg,opacity,back)>=4.5);
/** Export-only repair: minimally mix muted toward text until 90% panels meet WCAG.
 * Existing theme colours stay frozen. See share-theme.test.ts and README.md. */
export function exportInk(colors: ThemeColors): ThemeColors {
  if (passes(colors.muted,colors.bg,.9)) return { ...colors };
  const from = rgb(colors.muted), to = rgb(colors.text);
  for(let i=1;i<=1000;i++) {
    const muted = '#'+from.map((v,k) => Math.round(v+(to[k]!-v)*i/1000).toString(16).padStart(2,'0')).join('');
    if(passes(muted,colors.bg,.9)) return { ...colors, muted };
  }
  return { ...colors }; // custom themes with impossible contrast are rejected below
}
/** Lowest opacity in [0, .95] satisfying both extremes; throws for impossible custom themes. */
export function minPanelOpacity(colors: ThemeColors): number {
  const ok = (a: number) => passes(colors.text,colors.bg,a) && passes(colors.muted,colors.bg,a);
  if(!ok(.95)) throw new Error('This theme cannot reach 4.5:1 export contrast. Choose a higher-contrast theme.');
  let lo=0, hi=.95;
  for(let i=0;i<45;i++) { const mid=(lo+hi)/2; if(ok(mid)) hi=mid; else lo=mid; }
  return hi;
}
export function resolveVideoTheme(settings: Settings, prefersDark: boolean) {
  const id = settings.dayNight?.enabled ? (prefersDark ? settings.dayNight.dark : settings.dayNight.light) : null;
  const a = id && id !== settings.appearance.themeId ? withTheme(settings.appearance,themeById(id,settings.installedThemes)) : settings.appearance;
  const theme = themeById(a.themeId,settings.installedThemes);
  const colors = exportInk({ ...theme.colors, ...(a.accent && { accent:a.accent,onAccent:readableOn(a.accent) }) });
  const font = (id: string) => ({ ...(FONTS.find(f=>f.id===id) ?? FONTS[0]!) });
  const style = a.style ?? theme.style ?? 'soft';
  return { colors, minimumOpacity:minPanelOpacity(colors), radius:style==='terminal'||style==='classic'?4:24, fonts:{ ui:font(a.uiFont),timer:font(a.timerFont),scramble:font(a.scrambleFont) }, cube:normaliseCube(settings.cube) };
}
export type VideoTheme = ReturnType<typeof resolveVideoTheme>;
export async function loadExportFonts(theme: VideoTheme): Promise<void> {
  for(const font of Object.values(theme.fonts)) for(const weight of [400,700]) {
    const spec = `${font.weight ?? weight} 32px ${font.stack}`;
    const loaded=await document.fonts.load(spec);
    const bundled=font.id!=='system'&&font.id!=='arial';
    if((bundled&&loaded.length===0)||!document.fonts.check(spec)) throw new Error(`Export font unavailable: ${font.name}`);
  }
}
