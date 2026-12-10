import { Modal } from './Modal.js';
import { THEMES } from '../theme/themes.js';
import type { Settings } from '../data/settings.js';
import './MvpSettingsDialog.css';

export const MVP_SETTINGS_TABS = [
  { id: 'timer', label: 'Timer' },
  { id: 'appearance', label: 'Appearance' },
  { id: 'vision', label: 'Video' },
  { id: 'data', label: 'Data' },
] as const;

export const MVP_DECIMAL_OPTIONS: readonly [string, string][] = [['2', '0.01 s'], ['3', '0.001 s']];

export type SettingsTab = (typeof MVP_SETTINGS_TABS)[number]['id'];

type DataActions = {
  exportBackup: () => void;
  importBackup: () => void;
  exportCsv: () => void;
  importCsTimer: () => void;
};

interface Props {
  open: boolean;
  tab: SettingsTab;
  onTab: (tab: SettingsTab) => void;
  onClose: () => void;
  settings: Settings;
  onChange: (patch: Partial<Settings>) => void;
  onPickTheme: (themeId: string) => void;
  data: DataActions;
}

export function SettingsDialog({ open, tab, onTab, onClose, settings, onChange, onPickTheme, data }: Props) {
  return (
    <Modal open={open} onClose={onClose} title="Settings" className="mvp-settings-dialog">
      <div className="mvp-settings-layout">
        <nav className="mvp-settings-tabs" role="tablist" aria-label="Settings sections">
          {MVP_SETTINGS_TABS.map((item) => (
            <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} onClick={() => onTab(item.id)}>
              {item.label}
            </button>
          ))}
        </nav>
        <section className="mvp-settings-panel" role="tabpanel" aria-label={MVP_SETTINGS_TABS.find((item) => item.id === tab)?.label}>
          {tab === 'timer' && (
            <>
              <h3>Timer</h3>
              <CheckRow label="WCA inspection" hint="15 seconds, then +2; DNF after 17 seconds." checked={settings.inspection} onChange={(inspection) => onChange({ inspection })} />
              <SelectRow label="Input" value={settings.inputMode === 'typing' ? 'typing' : 'timer'} options={[["timer", "Timer"], ["typing", "Type times"]]} onChange={(inputMode) => onChange({ inputMode: inputMode as Settings['inputMode'] })} />
              <SelectRow label="Hold to start" value={String(settings.holdMs)} options={[["0", "Off"], ["300", "0.3 s"], ["550", "0.55 s"], ["1000", "1 s"]]} onChange={(holdMs) => onChange({ holdMs: Number(holdMs) })} />
              <SelectRow label="Misfire guard" value={String(settings.minSolveMs)} options={[["0", "Off"], ["300", "0.3 s"], ["1000", "1 s"], ["2000", "2 s"]]} onChange={(minSolveMs) => onChange({ minSolveMs: Number(minSolveMs) })} />
              <SelectRow label="Precision" value={String(settings.decimals)} options={MVP_DECIMAL_OPTIONS} onChange={(decimals) => onChange({ decimals: Number(decimals) as Settings['decimals'] })} />
            </>
          )}
          {tab === 'appearance' && (
            <>
              <h3>Appearance</h3>
              <p className="mvp-settings-hint">Choose one of five built-in themes. Your choice stays on this device.</p>
              <div className="mvp-theme-grid" role="radiogroup" aria-label="Theme">
                {THEMES.map((theme) => (
                  <button key={theme.id} type="button" role="radio" aria-checked={settings.appearance.themeId === theme.id} onClick={() => onPickTheme(theme.id)}>
                    <span className="mvp-theme-swatch" style={{ background: `linear-gradient(135deg, ${theme.colors.bg}, ${theme.colors.bg2})`, color: theme.colors.text }}>
                      <span className="mvp-theme-dot" style={{ background: theme.colors.accent }} />
                      {theme.name}
                    </span>
                  </button>
                ))}
              </div>
              <CheckRow label="Reduce motion" hint="Use simpler transitions and effects." checked={settings.appearance.reducedMotion} onChange={(reducedMotion) => onChange({ appearance: { ...settings.appearance, reducedMotion } })} />
            </>
          )}
          {tab === 'vision' && (
            <>
              <h3>Video reconstruction</h3>
              <p className="mvp-settings-hint">Camera frames and solve videos are processed in this browser and kept on this device.</p>
              <CheckRow label="Record solves for reconstruction" hint="Save a local video with each solve." checked={settings.features.camera} onChange={(camera) => onChange({ features: { ...settings.features, camera } })} />
              <CheckRow label="Check the scramble" hint="Compare the live cube with the generated scramble." checked={settings.scrambleCheck ?? false} onChange={(scrambleCheck) => onChange({ scrambleCheck })} />
              <CheckRow label="Reconstruct filmed solves" hint="Infer the move sequence from a saved solve video." checked={settings.videoReconstruct ?? false} onChange={(videoReconstruct) => onChange({ videoReconstruct })} />
              <SelectRow label="Top colour" value={settings.solvingOrientation?.top ?? 'yellow'} options={faceOptions} onChange={(top) => onChange({ solvingOrientation: { top: top as FaceColour, front: settings.solvingOrientation?.front ?? 'blue' } })} />
              <SelectRow label="Colour toward you" value={settings.solvingOrientation?.front ?? 'blue'} options={faceOptions} onChange={(front) => onChange({ solvingOrientation: { top: settings.solvingOrientation?.top ?? 'yellow', front: front as FaceColour } })} />
              <SelectRow label="Wide-turn notation" value={settings.wideMoves ?? 'lower'} options={[["lower", "r"], ["w", "Rw"]]} onChange={(wideMoves) => onChange({ wideMoves: wideMoves as Settings['wideMoves'] })} />
            </>
          )}
          {tab === 'data' && (
            <>
              <h3>Local data</h3>
              <p className="mvp-settings-hint">Solves, settings, and saved videos stay in this browser. Export a backup before changing devices or website address.</p>
              <ActionRow label="Full backup" action="Export backup" onClick={data.exportBackup} />
              <ActionRow label="Restore" action="Restore backup" onClick={data.importBackup} />
              <ActionRow label="Import" action="Import csTimer file" onClick={data.importCsTimer} />
              <ActionRow label="Current session" action="Export CSV" onClick={data.exportCsv} />
            </>
          )}
        </section>
      </div>
    </Modal>
  );
}

type FaceColour = NonNullable<Settings['solvingOrientation']>['top'];
const faceOptions: readonly [string, string][] = [['white', 'White'], ['yellow', 'Yellow'], ['green', 'Green'], ['blue', 'Blue'], ['red', 'Red'], ['orange', 'Orange']];

function CheckRow({ label, hint, checked, onChange }: { label: string; hint: string; checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <label className="mvp-settings-row">
      <span><strong>{label}</strong><small>{hint}</small></span>
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
    </label>
  );
}

function SelectRow({ label, value, options, onChange }: { label: string; value: string; options: readonly [string, string][]; onChange: (value: string) => void }) {
  return (
    <label className="mvp-settings-row">
      <span><strong>{label}</strong></span>
      <select aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
    </label>
  );
}

function ActionRow({ label, action, onClick }: { label: string; action: string; onClick: () => void }) {
  return (
    <div className="mvp-settings-row">
      <span><strong>{label}</strong></span>
      <button type="button" onClick={onClick}>{action}</button>
    </div>
  );
}
