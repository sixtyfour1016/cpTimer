import { LOCAL_VISION_ENABLED } from '../camera/visionClient.js';
import { PANEL_NAMES } from '../layout/model.js';
import { PANEL_FIELDS, optionsTitle, type ConfigurablePanel, type Field } from '../layout/panel-options.js';
import { Icon, Modal } from './Modal.js';
import { Select } from './Select.js';
import './PanelOptionsDialog.css';

type Options = Record<string, unknown>;

interface Props {
  /** The panel being configured; null keeps the dialog closed. */
  panel: ConfigurablePanel | null;
  options: object;
  /** Called on every edit with an updater applied to the newest options, so same-tick edits compose. */
  onChange: (update: (prev: Options) => Options) => void;
  onReset: () => void;
  onClose: () => void;
}

/** One generic form for every panel, built from its declarative fields. Edits apply live. */
export function PanelOptionsDialog({ panel, options, onChange, onReset, onClose }: Props) {
  return (
    <Modal open={panel !== null} onClose={onClose} title={panel ? optionsTitle(PANEL_NAMES[panel]) : 'Configure panel'} className="panel-options">
      {panel && <PanelOptionsForm panel={panel} options={options} onChange={onChange} />}
      <footer className="po-footer">
        <button type="button" className="ghost po-reset" onClick={onReset}>
          Reset to defaults
        </button>
        <button type="button" className="primary" onClick={onClose}>
          Done
        </button>
      </footer>
    </Modal>
  );
}

/**
 * The fields of one panel's options. Shared by the Configure dialog (right-click
 * a panel, or edit layout) and the Panels tab in Settings, so both always match.
 */
export function PanelOptionsForm({ panel, options, onChange }: { panel: ConfigurablePanel; options: object; onChange: Props['onChange'] }) {
  const values = options as Options;
  const fields = PANEL_FIELDS[panel] as ReadonlyArray<Field<Options>>;
  const set = (key: string, next: unknown | ((prev: unknown) => unknown)) =>
    onChange((prev) => ({ ...prev, [key]: typeof next === 'function' ? (next as (p: unknown) => unknown)(prev[key]) : next }));
  return (
    <div className="po-fields">
      {fields.filter((f) => LOCAL_VISION_ENABLED || panel !== 'camera' || (f.key !== 'checkScramble' && f.key !== 'reconstruct')).map((f) => (
        <div key={f.key} className={`po-field po-${f.kind}`}>
          {f.kind === 'toggle' && (
            <>
              <span className="po-label" id={`po-${panel}-${f.key}`}>
                {f.label}
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={values[f.key] === true}
                aria-labelledby={`po-${panel}-${f.key}`}
                className="switch"
                onClick={() => set(f.key, (cur: unknown) => cur !== true)}
              >
                <span className="switch-thumb" />
              </button>
            </>
          )}
          {f.kind === 'choice' && (
            <>
              <span className="po-label">{f.label}</span>
              <Select
                className="po-select"
                label={f.label}
                value={String(values[f.key])}
                options={f.choices.map((c) => ({ value: String(c.value), label: c.label, group: c.group, font: c.font }))}
                onChange={(v) => {
                  const choice = f.choices.find((c) => String(c.value) === v);
                  if (choice) set(f.key, choice.value);
                }}
              />
            </>
          )}
          {f.kind === 'multi' && (
            <MultiField
              label={f.label}
              choices={f.choices}
              value={Array.isArray(values[f.key]) ? (values[f.key] as string[]) : []}
              onChange={(fn) => set(f.key, (cur: unknown) => fn(Array.isArray(cur) ? (cur as string[]) : []))}
            />
          )}
        </div>
      ))}
    </div>
  );
}

/** Checked entries first, in their order with up/down buttons; unchecked ones after, appended when ticked. */
function MultiField(props: {
  label: string;
  choices: ReadonlyArray<{ value: string; label: string }>;
  value: string[];
  onChange: (update: (prev: string[]) => string[]) => void;
}) {
  const { label, choices, value, onChange } = props;
  const labelOf = (v: string) => choices.find((c) => c.value === v)?.label ?? v;
  const checked = value.filter((v) => choices.some((c) => c.value === v));
  const unchecked = choices.filter((c) => !checked.includes(c.value));
  const move = (v: string, by: number) =>
    onChange((prev) => {
      const next = prev.filter((x) => choices.some((c) => c.value === x));
      const i = next.indexOf(v);
      if (i < 0 || i + by < 0 || i + by >= next.length) return next;
      [next[i], next[i + by]] = [next[i + by]!, next[i]!];
      return next;
    });
  return (
    <fieldset className="po-multi">
      <legend className="po-label">{label}</legend>
      <ul>
        {checked.map((v, i) => (
          <li key={v}>
            <label>
              <input type="checkbox" checked onChange={() => onChange((prev) => prev.filter((x) => x !== v))} />
              {labelOf(v)}
            </label>
            <button type="button" className="icon-button po-move" aria-label={`Move ${labelOf(v)} up`} disabled={i === 0} onClick={() => move(v, -1)}>
              <span className="po-up"><Icon name="chevron" size={14} /></span>
            </button>
            <button
              type="button"
              className="icon-button po-move"
              aria-label={`Move ${labelOf(v)} down`}
              disabled={i === checked.length - 1}
              onClick={() => move(v, 1)}
            >
              <Icon name="chevron" size={14} />
            </button>
          </li>
        ))}
        {unchecked.map((c) => (
          <li key={c.value} className="po-off">
            <label>
              <input type="checkbox" checked={false} onChange={() => onChange((prev) => (prev.includes(c.value) ? prev : [...prev, c.value]))} />
              {c.label}
            </label>
          </li>
        ))}
      </ul>
    </fieldset>
  );
}
