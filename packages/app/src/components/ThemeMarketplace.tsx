import { useCallback, useEffect, useState } from 'react';
import { ContextMenu, type ContextMenuEntry } from './ContextMenu.js';
import { fetchCatalogue, fetchPackage, type CatalogueEntry } from '../theme/marketplace.js';
import { componentsOf, contentsLabel } from '../theme/globalTheme.js';
import { INSTALLED_PREFIX, type InstalledTheme, type ThemePackage } from '../theme/themePackage.js';
import './ThemeMarketplace.css';

interface Props {
  installed: readonly InstalledTheme[];
  /** The theme in use, to mark its card. */
  activeThemeId: string;
  onInstall: (pkg: ThemePackage) => void;
  onUse: (themeId: string) => void;
  onRemove: (themeId: string) => void;
}

type Load = { state: 'loading' } | { state: 'error'; message: string } | { state: 'ready'; entries: CatalogueEntry[] };

/** The theme store: browse the catalogue, download a theme, use it, remove it. */
export function ThemeMarketplace({ installed, activeThemeId, onInstall, onUse, onRemove }: Props) {
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<{ id: string; message: string } | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; items: ContextMenuEntry[] } | null>(null);
  /** Right-click a card: the same actions as its buttons. */
  const cardMenu = (themeId: string, entry?: CatalogueEntry) => (e: React.MouseEvent) => {
    e.preventDefault();
    const copy = installed.find((t) => t.id === themeId);
    const items: ContextMenuEntry[] = copy
      ? [
          { label: activeThemeId === themeId ? 'In use' : 'Use', disabled: activeThemeId === themeId, onSelect: () => onUse(themeId) },
          ...(entry ? [{ label: 'Download again', onSelect: () => void download(entry) }] : []),
          { kind: 'separator' },
          { label: 'Remove', danger: true, onSelect: () => onRemove(themeId) },
        ]
      : entry
        ? [{ label: 'Download', onSelect: () => void download(entry) }]
        : [];
    setMenu({ x: e.clientX, y: e.clientY, items });
  };

  const refresh = useCallback(() => {
    setLoad({ state: 'loading' });
    fetchCatalogue()
      .then((entries) => setLoad({ state: 'ready', entries }))
      .catch((e: Error) => setLoad({ state: 'error', message: e.message }));
  }, []);
  useEffect(refresh, [refresh]);

  const download = async (entry: CatalogueEntry) => {
    setBusy(entry.id);
    setError(null);
    try {
      onInstall(await fetchPackage(entry));
    } catch (e) {
      setError({ id: entry.id, message: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  if (load.state === 'loading') return <p className="muted">Loading the theme store…</p>;
  if (load.state === 'error') {
    return (
      <div className="market-empty">
        <p>The theme store could not be reached ({load.message}).</p>
        <button type="button" onClick={refresh}>
          Try again
        </button>
      </div>
    );
  }

  // Themes installed from a file that the store does not list still need a way to be removed.
  const listed = new Set(load.entries.map((e) => e.id));
  const fromFiles = installed.filter((t) => !listed.has(t.packageId));

  return (
    <div className="market">
      <ul className="market-grid">
        {load.entries.map((entry) => {
          const themeId = INSTALLED_PREFIX + entry.id;
          const copy = installed.find((t) => t.id === themeId);
          const isInstalled = !!copy;
          // An older copy that lacks parts the store's version now brings (say, a layout).
          const outdated = !!copy && entry.contains.some((c) => !componentsOf(copy).includes(c));
          const inUse = activeThemeId === themeId;
          return (
            <li key={entry.id} className="market-card" onContextMenu={cardMenu(themeId, entry)}>
              <Preview colors={entry.preview} />
              <div className="market-body">
                <h4>{entry.name}</h4>
                <p className="market-author">{entry.author}</p>
                <p className="market-desc">{entry.description}</p>
                <p className="market-contains">{contentsLabel(entry.contains)}</p>
                {error?.id === entry.id && (
                  <p className="market-error" role="alert">
                    Download failed: {error.message}
                  </p>
                )}
              </div>
              <div className="market-actions">
                {!isInstalled ? (
                  <button type="button" className="primary" disabled={busy !== null} onClick={() => void download(entry)}>
                    {busy === entry.id ? 'Downloading…' : 'Download'}
                  </button>
                ) : (
                  <>
                    {outdated && (
                      <button type="button" className="primary" disabled={busy !== null} onClick={() => void download(entry)}>
                        {busy === entry.id ? 'Updating…' : 'Update'}
                      </button>
                    )}
                    <button type="button" className={inUse || outdated ? '' : 'primary'} disabled={inUse} onClick={() => onUse(themeId)}>
                      {inUse ? 'In use' : 'Use'}
                    </button>
                    <button type="button" className="ghost" onClick={() => onRemove(themeId)}>
                      Remove
                    </button>
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {fromFiles.length > 0 && (
        <>
          <h4 className="market-heading">Installed from files</h4>
          <ul className="market-grid">
            {fromFiles.map((t) => (
              <li key={t.id} className="market-card" onContextMenu={cardMenu(t.id)}>
                <Preview colors={{ bg: t.colors.bg, panel: t.colors.panel, text: t.colors.text, accent: t.colors.accent }} />
                <div className="market-body">
                  <h4>{t.name}</h4>
                  {t.author && <p className="market-author">{t.author}</p>}
                  <p className="market-contains">{contentsLabel(componentsOf(t))}</p>
                </div>
                <div className="market-actions">
                  <button type="button" disabled={activeThemeId === t.id} onClick={() => onUse(t.id)}>
                    {activeThemeId === t.id ? 'In use' : 'Use'}
                  </button>
                  <button type="button" className="ghost" onClick={() => onRemove(t.id)}>
                    Remove
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}
    </div>
  );
}

/** A tiny timer screen in the theme's colours. */
function Preview({ colors }: { colors: CatalogueEntry['preview'] }) {
  return (
    <div className="market-preview" style={{ background: colors.bg, color: colors.text }} aria-hidden="true">
      <span className="market-preview-side" style={{ background: colors.panel }} />
      <span className="market-preview-time">12.34</span>
      <span className="market-preview-dot" style={{ background: colors.accent }} />
    </div>
  );
}
