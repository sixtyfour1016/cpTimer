import { ThemeMarketplace } from './ThemeMarketplace.js';
import type { InstalledTheme, ThemePackage } from '../theme/themePackage.js';
import './StorePage.css';

interface Props {
  installed: readonly InstalledTheme[];
  activeThemeId: string;
  onInstall: (pkg: ThemePackage) => void;
  onUse: (themeId: string) => void;
  onRemove: (themeId: string) => void;
}

/** The themes store as its own page, like Insights: browse, download, use and remove themes. */
export function StorePage(props: Props) {
  return (
    <div className="store-page">
      <div className="store-inner">
        <header className="store-header">
          <h2>Themes store</h2>
          <p className="muted">
            Download a theme and it joins your themes in Settings › Appearance. Themes are colours, fonts and surface
            style only, so they are safe to install. Removing the one you are using puts you back on the default theme.
          </p>
        </header>
        <ThemeMarketplace {...props} />
      </div>
    </div>
  );
}
