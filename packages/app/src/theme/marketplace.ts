/**
 * The theme marketplace: a catalogue (index.json) listing theme packages, each
 * a separate JSON file next to it. Today the app serves its own catalogue from
 * /themes/; pointing CATALOGUE_URL at a hosted store is the only change needed
 * to swap it, because everything downloaded is checked by parseThemePackage.
 */
import { isColor, parseThemePackage, type ThemePackage } from './themePackage.js';
import { COMPONENTS, type Component } from './globalTheme.js';

export const CATALOGUE_URL = '/themes/index.json';

export interface CatalogueEntry {
  id: string;
  name: string;
  author: string;
  description: string;
  /** The package file, relative to the catalogue. */
  file: string;
  /** Colours for the card, so the list draws without downloading every package. */
  preview: { bg: string; panel: string; text: string; accent: string };
  /** What the package brings (colours, fonts, layout…), shown on the card; colours when not listed. */
  contains: Component[];
}

const record = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {});
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
/** A file name in the catalogue's own folder: no slashes, no way out of it. */
const FILE = /^[a-z0-9][a-z0-9-]*\.json$/;

/** The catalogue's entries, keeping only well-formed ones. */
export function parseCatalogue(data: unknown): CatalogueEntry[] {
  const themes = record(data).themes;
  if (!Array.isArray(themes)) throw new Error('the catalogue has no theme list');
  return themes.flatMap((item): CatalogueEntry[] => {
    const e = record(item);
    const p = record(e.preview);
    const preview = { bg: p.bg, panel: p.panel, text: p.text, accent: p.accent };
    if (typeof e.id !== 'string' || typeof e.file !== 'string' || !FILE.test(e.file)) return [];
    if (!Object.values(preview).every(isColor)) return [];
    return [
      {
        id: e.id,
        name: str(e.name, 40) || e.id,
        author: str(e.author, 60),
        description: str(e.description, 200),
        file: e.file,
        preview: preview as CatalogueEntry['preview'],
        contains: Array.isArray(e.contains) ? COMPONENTS.filter((c) => (e.contains as unknown[]).includes(c)) : ['colours'],
      },
    ];
  });
}

type Fetch = (url: string) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

const getJson = async (fetchFn: Fetch, url: string): Promise<unknown> => {
  const res = await fetchFn(url);
  if (!res.ok) throw new Error(`the store answered ${res.status}`);
  return res.json();
};

export const fetchCatalogue = async (fetchFn: Fetch = fetch, url = CATALOGUE_URL): Promise<CatalogueEntry[]> =>
  parseCatalogue(await getJson(fetchFn, url));

/** Downloads and checks one package; its id must match the catalogue entry. */
export async function fetchPackage(entry: CatalogueEntry, fetchFn: Fetch = fetch, url = CATALOGUE_URL): Promise<ThemePackage> {
  // Package files sit next to the catalogue (FILE keeps them in that folder).
  const pkg = parseThemePackage(await getJson(fetchFn, url.slice(0, url.lastIndexOf('/') + 1) + entry.file));
  if (pkg.id !== entry.id) throw new Error('the downloaded theme is not the one listed');
  return pkg;
}
