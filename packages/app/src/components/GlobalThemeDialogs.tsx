import { useEffect, useRef, useState } from 'react';
import {
  COMPONENTS,
  COMPONENT_LABELS,
  GROUP_LABELS,
  GROUP_OF,
  componentsOf,
  defaultSelection,
  type Component,
  type Group,
} from '../theme/globalTheme.js';
import type { Theme } from '../theme/themes.js';
import type { ThemeExtras } from '../theme/themeExtras.js';
import { Modal } from './Modal.js';
import './GlobalThemeDialogs.css';

type AnyTheme = Theme & { extras?: ThemeExtras };
const GROUPS: readonly Group[] = ['appearance', 'layout'];
const GROUP_HINTS: Record<Group, string> = {
  appearance: 'Colours, fonts, cube, wallpaper and sounds',
  layout: 'Which panels are on, where they sit and their options',
};

/** A checkbox that can show "some of these" (a group with only part of it ticked). */
function Check({ checked, partly, onChange, children }: { checked: boolean; partly?: boolean; onChange: (on: boolean) => void; children: React.ReactNode }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = !!partly && !checked;
  }, [partly, checked]);
  return (
    <label className="gt-check">
      <input ref={ref} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{children}</span>
    </label>
  );
}

/** Group checkboxes over per-component ones (Plasma's "More options"), for the components on offer. */
function ComponentPicker({ offered, chosen, setChosen }: { offered: readonly Component[]; chosen: Component[]; setChosen: (c: Component[]) => void }) {
  const groups = GROUPS.filter((g) => offered.some((c) => GROUP_OF[c] === g));
  const inGroup = (g: Group) => offered.filter((c) => GROUP_OF[c] === g);
  const setGroup = (g: Group, on: boolean) =>
    setChosen(on ? [...new Set([...chosen, ...inGroup(g)])] : chosen.filter((c) => GROUP_OF[c] !== g));
  const toggle = (c: Component, on: boolean) => setChosen(on ? [...chosen, c] : chosen.filter((x) => x !== c));
  return (
    <>
      <div className="gt-groups">
        {groups.map((g) => {
          const all = inGroup(g).every((c) => chosen.includes(c));
          const some = inGroup(g).some((c) => chosen.includes(c));
          return (
            <Check key={g} checked={all} partly={some} onChange={(on) => setGroup(g, on)}>
              <strong>{GROUP_LABELS[g]}</strong>
              <small>{g === 'layout' ? GROUP_HINTS.layout : inGroup(g).map((c) => COMPONENT_LABELS[c]).join(', ')}</small>
            </Check>
          );
        })}
      </div>
      <details className="gt-more">
        <summary>More options</summary>
        {groups.map((g) => (
          <fieldset key={g}>
            <legend>{GROUP_LABELS[g]}</legend>
            {inGroup(g).map((c) => (
              <Check key={c} checked={chosen.includes(c)} onChange={(on) => toggle(c, on)}>
                {COMPONENT_LABELS[c]}
              </Check>
            ))}
          </fieldset>
        ))}
      </details>
    </>
  );
}

/** Plasma's apply choice: appearance on, layout off by default, More options per component. */
export function ApplyThemeDialog({ theme, onApply, onClose }: { theme: AnyTheme | null; onApply: (chosen: Component[]) => void; onClose: () => void }) {
  const [chosen, setChosen] = useState<Component[]>([]);
  useEffect(() => {
    if (theme) setChosen(defaultSelection(theme));
  }, [theme]);
  const offered = theme ? componentsOf(theme) : [];
  return (
    <Modal open={theme !== null} onClose={onClose} title={theme ? `Apply ${theme.name}` : 'Apply theme'} className="gt-dialog">
      <p className="gt-lead">The following will be applied by this global theme:</p>
      <ComponentPicker offered={offered} chosen={chosen} setChosen={setChosen} />
      <p className="gt-note muted">You can undo this straight after.</p>
      <footer className="gt-footer">
        <button type="button" className="ghost" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="primary" disabled={chosen.length === 0} onClick={() => onApply(chosen)}>
          Apply
        </button>
      </footer>
    </Modal>
  );
}

/** Plasma's "Save Current Theme…": name it, pick what goes in, keep it here and/or download it. */
export function SaveThemeDialog({
  open,
  onSave,
  onClose,
}: {
  open: boolean;
  onSave: (name: string, chosen: Component[], download: boolean) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState('My theme');
  const [chosen, setChosen] = useState<Component[]>(COMPONENTS.filter((c) => GROUP_OF[c] === 'appearance'));
  const save = (download: boolean) => onSave(name.trim() || 'My theme', chosen.includes('colours') ? chosen : ['colours', ...chosen], download);
  return (
    <Modal open={open} onClose={onClose} title="Save current theme" className="gt-dialog">
      <label className="gt-name">
        <span>Name</span>
        <input type="text" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} autoFocus />
      </label>
      <p className="gt-lead">Include:</p>
      <ComponentPicker offered={COMPONENTS} chosen={chosen} setChosen={setChosen} />
      <p className="gt-note muted">An uploaded wallpaper picture is not included; colour and animated wallpapers are.</p>
      <footer className="gt-footer">
        <button type="button" className="ghost" onClick={onClose}>
          Cancel
        </button>
        <button type="button" onClick={() => save(true)}>
          Save and download
        </button>
        <button type="button" className="primary" onClick={() => save(false)}>
          Save
        </button>
      </footer>
    </Modal>
  );
}
