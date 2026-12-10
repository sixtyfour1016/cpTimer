import { useMemo, useState } from 'react';
import type { EventId } from '@cube/timer';
import { EVENTS, eventDef } from '../events.js';
import type { Settings } from '../data/settings.js';
import {
  brandCounts, defaultPuzzle, defaultSetup, modelsFor, puzzles, searchModels, versionOf,
} from '../gear/catalogue.js';
import {
  archiveCube, deleteCube, logChange, newCube, saveCube, useCubes, withActiveCube,
} from '../gear/store.js';
import { useLubes } from '../gear/lubes-store.js';
import { lubeName, snapshotLubes } from '../gear/lubes.js';
import type { CubeLube, CubeModel, CubeRow, CubeSetup, LubeRow, SetupChange } from '../gear/types.js';
import { LubePicker } from './LubesPanel.js';
import { Select } from './Select.js';
import {
  CHANGE_KINDS, addLube, defaultChangeKind, describeChanges, applyLubes, applyVersionChange, applySettingChange, dropActiveCube, stepDrops, modelLabel, modelOf,
  setupDiffers, splitArchived, stepForKey, summary,
} from './cubes-logic.js';
import './CubesPanel.css';

interface Props {
  settings: Settings;
  onChange: (patch: Partial<Settings>) => void;
  /** The event of the current session; cubes are listed and added for it by default. */
  event: EventId;
}

export function CubesPanel({ settings, onChange, event }: Props) {
  const cubes = useCubes();
  const lubes = useLubes();
  const [view, setView] = useState<{ kind: 'list' } | { kind: 'add' } | { kind: 'edit'; id: string }>({ kind: 'list' });
  const editing = view.kind === 'edit' ? cubes.find((c) => c.id === view.id) : undefined;

  if (view.kind === 'add') {
    return (
      <AddCube
        event={event}
        onDone={(id) => setView(id ? { kind: 'edit', id } : { kind: 'list' })}
      />
    );
  }
  /** Removes the cube, clears it from the active-cube setting and returns to the list. */
  const remove = async (id: string) => {
    try {
      await deleteCube(id);
    } finally {
      const next = dropActiveCube(settings.activeCube, id);
      if (next) onChange({ activeCube: next });
      setView({ kind: 'list' });
    }
  };
  if (editing) {
    return (
      <CubeEditor key={editing.id} cube={editing} lubes={lubes} onBack={() => setView({ kind: 'list' })} onDelete={() => remove(editing.id)} />
    );
  }
  return (
    <CubeList
      cubes={cubes}
      lubes={lubes}
      event={event}
      settings={settings}
      onChange={onChange}
      onAdd={() => setView({ kind: 'add' })}
      onOpen={(id) => setView({ kind: 'edit', id })}
      onDelete={remove}
    />
  );
}

function CubeList({
  cubes, lubes, event, settings, onChange, onAdd, onOpen, onDelete,
}: {
  cubes: CubeRow[];
  lubes: LubeRow[];
  event: EventId;
  settings: Settings;
  onChange: (patch: Partial<Settings>) => void;
  onAdd: () => void;
  onOpen: (id: string) => void;
  onDelete: (id: string) => Promise<void>;
}) {
  const { live, archived } = splitArchived(cubes);
  const row = (c: CubeRow) => (
    <CubeItem
      key={c.id}
      cube={c}
      lubes={lubes}
      active={settings.activeCube?.[c.event] === c.id}
      onOpen={() => onOpen(c.id)}
      onDelete={() => onDelete(c.id)}
      onActivate={() => onChange({ activeCube: withActiveCube(settings, c.event, c.id) })}
    />
  );
  return (
    <>
      <div className="cubes-head">
        <p className="muted tab-intro">
          Your cubes and how each is set up. Every solve remembers the setup it was timed with.
        </p>
        <button type="button" className="primary" onClick={onAdd}>
          Add cube
        </button>
      </div>
      {live.length === 0 && (
        <p className="muted">No cubes yet. Add the one you are solving {eventDef(event).name} with.</p>
      )}
      <ul className="cubes-list">{live.map(row)}</ul>
      {archived.length > 0 && (
        <details className="cubes-archived">
          <summary>Archived ({archived.length})</summary>
          <ul className="cubes-list">{archived.map(row)}</ul>
        </details>
      )}
    </>
  );
}

function CubeItem({
  cube, lubes, active, onOpen, onActivate, onDelete,
}: {
  cube: CubeRow;
  lubes: LubeRow[];
  active: boolean;
  onOpen: () => void;
  onActivate: () => void;
  onDelete: () => Promise<void>;
}) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <li className={`cube-item${active ? ' is-active' : ''}`}>
      <button type="button" className="cp-open" onClick={onOpen}>
        <span className="cube-name">
          {cube.name}
          {active && <span className="cube-badge">Active for {eventDef(cube.event).short}</span>}
        </span>
        <span className="cube-model">{modelLabel(cube)}</span>
        <span className="cube-summary muted">{summary(cube, cube.setup, lubes) || 'Default setup'}</span>
      </button>
      {!asking && (
        <div className="cp-actions" role="group" aria-label={`Actions for ${cube.name}`}>
          {!cube.archived && !active && (
            <button type="button" onClick={onActivate}>
              Make active
            </button>
          )}
          <button type="button" onClick={() => void archiveCube(cube.id, !cube.archived)}>
            {cube.archived ? 'Restore' : 'Archive'}
          </button>
          <button type="button" className="danger" onClick={() => setAsking(true)}>
            Delete
          </button>
        </div>
      )}
      {asking && (
        /* Delete with an inline two-step confirmation (no window.confirm, which embedded browsers block). */
        <div className="cp-confirm" role="group" aria-label="Confirm delete">
          <span className="cp-confirm-text">Delete cube? Solves keep their setup.</span>
          <div className="cp-actions">
            <button
              type="button"
              className="danger"
              disabled={busy}
              onClick={() => {
                setBusy(true);
                void onDelete().catch(() => { setBusy(false); setAsking(false); });
              }}
            >
              Delete
            </button>
            <button type="button" disabled={busy} onClick={() => setAsking(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </li>
  );
}

function AddCube({ event, onDone }: { event: EventId; onDone: (id?: string) => void }) {
  const [puzzle, setPuzzle] = useState<EventId>(() => defaultPuzzle(event));
  const [brand, setBrand] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<CubeModel | 'other' | null>(null);
  const [versionId, setVersionId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [otherBrand, setOtherBrand] = useState('');
  const [otherEvent, setOtherEvent] = useState<EventId>(puzzle);
  const puzzleName = puzzles().find((p) => p.event === puzzle)?.name ?? eventDef(puzzle).name;
  const brandRows = useMemo(() => brandCounts(puzzle), [puzzle]);
  const brandModels = useMemo(() => (brand ? modelsFor(brand, puzzle) : []), [brand, puzzle]);
  const results = useMemo(() => (query.trim() ? searchModels(query, puzzle).slice(0, 40) : []), [query, puzzle]);

  const create = () => {
    const cube =
      picked === 'other'
        ? newCube({ name: name.trim() || otherBrand.trim() || 'My cube', event: otherEvent, brand: otherBrand.trim() || undefined })
        : picked
          ? newCube({ name: name.trim() || picked.name, event: picked.event, modelId: picked.id, setup: defaultSetup(picked, versionId ?? undefined) })
          : null;
    if (!cube) return;
    void saveCube(cube).then(() => onDone(cube.id));
  };

  const pickModel = (m: CubeModel) => {
    setPicked(m);
    setVersionId(m.versions.length === 1 ? m.versions[0]!.id : null);
    setName('');
  };

  /** A model with several versions asks which one first. */
  if (picked && picked !== 'other' && versionId === null) {
    return (
      <>
        <nav className="cp-crumbs" aria-label="Add cube steps">
          <button type="button" className="cp-crumb" onClick={() => setPicked(null)}>
            Back
          </button>
        </nav>
        <h3 className="cp-title">
          {picked.brand} {picked.name}
        </h3>
        <h4 className="cp-sub">{brand ? '4. Version' : 'Version'}</h4>
        <ul className="cp-results">
          {picked.versions.map((v) => (
            <li key={v.id}>
              <button type="button" className="cp-pick" onClick={() => setVersionId(v.id)}>
                <span>{v.label}</span>
              </button>
            </li>
          ))}
        </ul>
      </>
    );
  }

  if (picked) {
    const model = picked === 'other' ? null : picked;
    return (
      <>
        <nav className="cp-crumbs" aria-label="Add cube steps">
          <button
            type="button"
            className="cp-crumb"
            onClick={() => (model && model.versions.length > 1 ? setVersionId(null) : setPicked(null))}
          >
            Back
          </button>
        </nav>
        <h3 className="cp-title">{model ? `${model.brand} ${model.name}` : 'Other cube (not listed)'}</h3>
        {model && model.versions.length > 1 && (
          <p className="muted cp-hint">{versionOf(model, versionId ?? undefined).label}</p>
        )}
        {!model && (
          <>
            <Field label="Brand">
              <input type="text" value={otherBrand} onChange={(e) => setOtherBrand(e.target.value)} autoFocus />
            </Field>
            <Field label="Puzzle">
              <Select
                className="select-fill"
                label="Puzzle"
                value={otherEvent}
                options={EVENTS.map((e) => ({ value: e.id, label: e.name }))}
                onChange={(v) => setOtherEvent(v as EventId)}
              />
            </Field>
          </>
        )}
        <Field label="Name">
          <input
            type="text"
            value={name}
            placeholder={model ? model.name : 'My cube'}
            onChange={(e) => setName(e.target.value)}
            autoFocus={!!model}
          />
        </Field>
        <p className="muted cp-hint">Your own name for this cube, e.g. "Yiheng PB cube".</p>
        <div className="button-row">
          <button type="button" className="primary" onClick={create}>
            Create cube
          </button>
          <button type="button" className="ghost" onClick={() => onDone()}>
            Cancel
          </button>
        </div>
      </>
    );
  }

  const searching = query.trim() !== '';
  return (
    <>
      <nav className="cp-crumbs" aria-label="Add cube steps">
        <button type="button" className="cp-crumb" onClick={() => (brand ? setBrand(null) : onDone())}>
          Back
        </button>
        <span className="muted">
          <button type="button" className="cp-crumb" onClick={() => setBrand(null)}>
            {puzzleName}
          </button>
          {brand && <> / {brand}</>}
        </span>
      </nav>
      <h3 className="cp-title">Add a cube</h3>

      {!brand && (
        <>
          <Field label="1. Puzzle">
            <Select
              className="select-fill"
              label="Puzzle"
              value={puzzle}
              options={puzzles().map((p) => ({ value: p.event, label: p.name }))}
              onChange={(v) => {
                setPuzzle(v as EventId);
                setOtherEvent(v as EventId);
                setQuery('');
              }}
            />
          </Field>
          <input
            type="text"
            className="cp-search"
            placeholder={`Search ${puzzleName} models, e.g. weilong`}
            aria-label="Search cube models"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </>
      )}

      {searching && !brand ? (
        <ul className="cp-results">
          {results.map((m) => (
            <li key={m.id}>
              <button type="button" className="cp-pick" onClick={() => pickModel(m)}>
                <span>
                  {m.brand} {m.name}
                </span>
              </button>
            </li>
          ))}
          {results.length === 0 && <li className="muted cp-empty">No match.</li>}
        </ul>
      ) : brand ? (
        <>
          <h4 className="cp-sub">3. Model</h4>
          <ul className="cp-results">
            {brandModels.map((m) => (
              <li key={m.id}>
                <button type="button" className="cp-pick" onClick={() => pickModel(m)}>
                  <span>{m.name}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <>
          <h4 className="cp-sub">2. Brand</h4>
          <ul className="cp-results">
            {brandRows.map((b) => (
              <li key={b.brand}>
                <button type="button" className="cp-pick" onClick={() => setBrand(b.brand)}>
                  <span>{b.brand}</span>
                  <span className="muted">{b.count}</span>
                </button>
              </li>
            ))}
            <li>
              <button type="button" className="cp-pick" onClick={() => setPicked('other')}>
                Other / not listed
              </button>
            </li>
          </ul>
        </>
      )}
    </>
  );
}


function CubeEditor({
  cube, lubes, onBack, onDelete,
}: { cube: CubeRow; lubes: LubeRow[]; onBack: () => void; onDelete: () => Promise<void> }) {
  const model = modelOf(cube);
  const [draft, setDraft] = useState<CubeSetup>(cube.setup);
  const [pickedKind, setPickedKind] = useState<SetupChange | null>(null);
  const [note, setNote] = useState('');
  const dirty = setupDiffers(draft, cube.setup);
  /** What the user chose, else a guess from what they changed (a lube edit says Lubed). */
  const kind = pickedKind ?? defaultChangeKind(cube.setup, draft);
  const changes = describeChanges(model, cube.setup, draft, lubes);
  const [adding, setAdding] = useState<number | null>(null);
  const [notice, setNotice] = useState('');

  const save = () => {
    void logChange(cube.id, kind, note.trim(), applyLubes(draft, snapshotLubes(draft.lubes ?? [], lubes))).then(() => {
      setNote('');
      setPickedKind(null);
    });
  };
  const discard = () => { setDraft(cube.setup); setPickedKind(null); setNote(''); };
  const rows = draft.lubes ?? [];
  const setRows = (next: readonly CubeLube[]) => setDraft((d) => ({ ...d, lubes: next }));
  const editRow = (i: number, patch: Partial<CubeLube>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  return (
    <>
      <button type="button" className="ghost cp-back" onClick={onBack}>
        Back
      </button>
      <h3 className="cp-title">{modelLabel(cube)}</h3>

      <Field label="Name">
        <input
          type="text"
          defaultValue={cube.name}
          onBlur={(e) => {
            const v = e.target.value.trim();
            if (v && v !== cube.name) void saveCube({ ...cube, name: v });
          }}
        />
      </Field>

      {model && model.versions.length > 1 && (
        <Field label="Version">
          <Select
            className="cp-version"
            label="Version"
            value={draft.versionId ?? model.versions[0]!.id}
            options={model.versions.map((v) => ({ value: v.id, label: v.label }))}
            searchable={false}
            onChange={(v) => setDraft((d) => applyVersionChange(model, d, v))}
          />
        </Field>
      )}

      {model &&
        versionOf(model, draft.versionId).settings.map((s) => (
          <Field key={s.key} label={s.label}>
            <LevelControl
              label={s.label}
              min={s.min}
              max={s.max}
              value={draft.settings[s.key] ?? s.defaultValue}
              lowLabel={s.lowLabel}
              highLabel={s.highLabel}
              onChange={(v) => setDraft((d) => applySettingChange(model, d, s.key, v))}
            />
          </Field>
        ))}

      <section className="cp-lube" aria-label="Lube">
        <div className="cp-lube-head">
          <span className="setting-label">Lube</span>
          <button type="button" className="cp-add" onClick={() => { setNotice(''); setRows([...rows, { name: '', drops: 1 }]); setAdding(lubes.some((l) => !l.archived) ? null : rows.length); }}>
            Add lube
          </button>
        </div>
        {notice && <p className="cp-notice" role="status">{notice}</p>}
        {rows.length === 0 ? (
          <p className="muted cp-hint cp-lube-empty">
            No lube yet. Add the lubes you've put in this cube and how many drops of each.
          </p>
        ) : (
          <div className="cp-lube-cols muted" aria-hidden="true">
            <span>Lube</span>
            <span>Drops</span>
            <span />
          </div>
        )}
        {rows.map((r, i) => (
          <div key={i}>
            <div className="cp-lube-row">
              <Select
                className="select-fill"
                label="Lube"
                value={r.lubeId ?? ''}
                options={[
                  ...(r.lubeId === undefined ? [{ value: '', label: 'Choose lube…' }] : []),
                  ...(r.lubeId !== undefined && !lubes.some((l) => l.id === r.lubeId)
                    ? [{ value: r.lubeId, label: `${lubeName(r, lubes)} (removed)` }]
                    : []),
                  ...lubes
                    .filter((l) => !l.archived || l.id === r.lubeId)
                    .map((l) => ({ value: l.id, label: `${l.name}${l.archived ? ' (archived)' : ''}` })),
                ]}
                actions={[{ id: 'add-lube', label: 'Add lube…', icon: 'plus', onSelect: () => setAdding(i) }]}
                onChange={(v) => {
                  const row = lubes.find((l) => l.id === v);
                  if (row) editRow(i, { lubeId: row.id, name: row.name });
                }}
              />
              <div className="cp-drops" role="group" aria-label="Drops">
                <button type="button" className="cp-step" aria-label="Fewer drops" disabled={r.drops <= 1} onClick={() => editRow(i, { drops: stepDrops(r.drops, -1) })}>
                  −
                </button>
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={99}
                  aria-label="Drops"
                  value={r.drops}
                  onChange={(e) => editRow(i, { drops: stepDrops(Number(e.target.value), 0) })}
                  onKeyDown={(e) => {
                    if (e.key === '+' || e.key === '=') { e.preventDefault(); editRow(i, { drops: stepDrops(r.drops, 1) }); }
                    else if (e.key === '-') { e.preventDefault(); editRow(i, { drops: stepDrops(r.drops, -1) }); }
                  }}
                />
                <button type="button" className="cp-step" aria-label="More drops" disabled={r.drops >= 99} onClick={() => editRow(i, { drops: stepDrops(r.drops, 1) })}>
                  +
                </button>
                <span className="cp-drops-unit muted" aria-hidden="true">{r.drops === 1 ? 'drop' : 'drops'}</span>
              </div>
              <button type="button" className="cp-remove" aria-label="Remove lube" onClick={() => { setRows(rows.filter((_, j) => j !== i)); setAdding(null); }}>
                <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8h5.8l.6-8" />
                </svg>
                Remove
              </button>
            </div>
            {adding === i && (
              <LubePicker
                onCancel={() => setAdding(null)}
                onPick={(row) => { editRow(i, { lubeId: row.id, name: row.name }); setAdding(null); setNotice(`Added ${row.name} to your lubes and to this cube.`); }}
              />
            )}
          </div>
        ))}
      </section>

      {dirty && (
        <div className="cp-savebar" role="group" aria-label="Save change">
          <div className="cp-savebar-head">
            <strong>Unsaved changes</strong>
            {changes.length > 0 && <span className="cp-savebar-summary">{changes.join(', ')}</span>}
          </div>
          <div className="cp-kinds-wrap">
            <span className="cp-kinds-label" id="cp-kinds-label">What did you do?</span>
            <div
              className="cp-kinds"
              role="radiogroup"
              aria-labelledby="cp-kinds-label"
              onKeyDown={(e) => {
                const i = CHANGE_KINDS.findIndex(([k]) => k === kind);
                const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
                if (!d) return;
                e.preventDefault();
                const next = CHANGE_KINDS[(i + d + CHANGE_KINDS.length) % CHANGE_KINDS.length]![0];
                setPickedKind(next);
                e.currentTarget.querySelector<HTMLButtonElement>(`[data-kind="${next}"]`)?.focus();
              }}
            >
              {CHANGE_KINDS.map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  data-kind={k}
                  aria-checked={kind === k}
                  tabIndex={kind === k ? 0 : -1}
                  onClick={() => setPickedKind(k)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <input
            type="text"
            className="cp-note"
            aria-label="Note"
            placeholder="Note, e.g. 'new springs'"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <div className="button-row cp-savebar-actions">
            <button type="button" className="primary" onClick={save}>
              Save change
            </button>
            <button type="button" className="ghost" onClick={discard}>
              Discard
            </button>
          </div>
        </div>
      )}

      <Field label="Notes">
        <textarea
          rows={3}
          defaultValue={cube.notes ?? ''}
          onBlur={(e) => {
            if (e.target.value !== (cube.notes ?? '')) void saveCube({ ...cube, notes: e.target.value });
          }}
        />
      </Field>

      <div className="cp-actions cp-delete-row">
        <DeleteCube onDelete={onDelete} />
      </div>

      <h4 className="cp-sub">Setup log</h4>
      {cube.log.length === 0 ? (
        <p className="muted">No saved changes yet.</p>
      ) : (
        <ol className="cp-log">
          {cube.log.map((e, i) => ({ e, i })).reverse().map(({ e, i }) => {
            // What changed is read off the entry before it; the first entry has nothing to compare with.
            const diff = i > 0 ? describeChanges(model, cube.log[i - 1]!.setup, e.setup, lubes) : [];
            return (
              <li key={`${e.at}-${i}`}>
                <div className="cp-log-head">
                  <span>{new Date(e.at).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}</span>
                  <span className="muted">{CHANGE_KINDS.find(([k]) => k === e.kind)?.[1] ?? e.kind}</span>
                </div>
                {e.note && <div>{e.note}</div>}
                {i === 0 ? (
                  <div className="muted">Started with: {summary(cube, e.setup, lubes) || 'Default setup'}</div>
                ) : diff.length > 0 ? (
                  <div className="cp-log-diff">{diff.join(' · ')}</div>
                ) : (
                  <div className="muted">No change to settings or lube</div>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="cp-field">
      <span className="setting-label">{label}</span>
      <span className="cp-field-control">{children}</span>
    </label>
  );
}

/** The scale word as read in "1 = strongest": the catalogue's strong/weak become superlatives. */
const levelWord = (w?: string): string => ({ strong: 'strongest', weak: 'weakest' }[w ?? ''] ?? w ?? '');

/** A row of numbered steps from min to max: a radiogroup with arrow-key support. */
function LevelControl({
  label, min, max, value, lowLabel, highLabel, onChange,
}: {
  label: string;
  min: number;
  max: number;
  value: number;
  lowLabel?: string;
  highLabel?: string;
  onChange: (v: number) => void;
}) {
  const steps = Array.from({ length: max - min + 1 }, (_, i) => min + i);
  const onKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const next = stepForKey(e.key, value, min, max);
    if (next === null) return;
    e.preventDefault();
    onChange(next);
    const el = e.currentTarget.querySelector<HTMLButtonElement>(`[data-step="${next}"]`);
    el?.focus();
  };
  return (
    <div className="level">
      <div className="segmented level-steps" role="radiogroup" aria-label={label} onKeyDown={onKey}>
        {steps.map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            data-step={n}
            aria-checked={value === n}
            tabIndex={value === n ? 0 : -1}
            onClick={() => onChange(n)}
          >
            {n}
          </button>
        ))}
      </div>
      {(lowLabel || highLabel) && (
        <>
          <div className="level-ends" aria-hidden="true">
            <span>{lowLabel}</span>
            <span>{highLabel}</span>
          </div>
          <p className="level-help">
            {min} = {levelWord(lowLabel)} … {max} = {levelWord(highLabel)}
          </p>
        </>
      )}
    </div>
  );
}

/** Delete with an inline two-step confirmation (used in the cube editor). */
function DeleteCube({ onDelete }: { onDelete: () => Promise<void> }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!asking) {
    return (
      <button type="button" className="danger" onClick={() => setAsking(true)}>
        Delete cube
      </button>
    );
  }
  return (
    <span className="cp-confirm cp-confirm-inline" role="group" aria-label="Confirm delete">
      <span className="cp-confirm-text">Delete cube? Solves keep their setup.</span>
      <button
        type="button"
        className="danger"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          void onDelete().catch(() => { setBusy(false); setAsking(false); });
        }}
      >
        Delete
      </button>
      <button type="button" disabled={busy} onClick={() => setAsking(false)}>
        Cancel
      </button>
    </span>
  );
}
