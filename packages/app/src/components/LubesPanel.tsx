import { useMemo, useState } from 'react';
import { newId } from '../data/db.js';
import { useCubes } from '../gear/store.js';
import {
  KIND_LABELS, LUBE_KINDS, cubesUsing, findLube, lubeDetail, lubeFromModel, lubeLabel, searchLubes, VISCOSITY_LEGEND,
} from '../gear/lubes.js';
import { archiveLube, deleteLube, newLube, saveLube, useLubes } from '../gear/lubes-store.js';
import type { CubeRow, LubeKind, LubeModel, LubeRow } from '../gear/types.js';
import { Select } from './Select.js';
import './CubesPanel.css';
import './LubesPanel.css';

/** The Lubes settings tab: the user's lubes, and which cubes use each. */
export function LubesPanel() {
  const lubes = useLubes();
  const cubes = useCubes();
  const [view, setView] = useState<{ kind: 'list' } | { kind: 'add' } | { kind: 'edit'; id: string; added?: boolean }>({ kind: 'list' });
  const editing = view.kind === 'edit' ? lubes.find((l) => l.id === view.id) : undefined;

  if (view.kind === 'add') {
    return (
      <>
        <button type="button" className="ghost cp-back" onClick={() => setView({ kind: 'list' })}>
          Back
        </button>
        <h3 className="cp-title">Add a lube</h3>
        <LubePicker onPick={(row) => setView({ kind: 'edit', id: row.id, added: true })} onCancel={() => setView({ kind: 'list' })} />
      </>
    );
  }
  if (editing) {
    return (
      <LubeEditor
        key={editing.id}
        lube={editing}
        added={view.kind === 'edit' && view.added === true}
        cubes={cubesUsing(editing.id, cubes)}
        onBack={() => setView({ kind: 'list' })}
        onDelete={async () => {
          await deleteLube(editing.id);
          setView({ kind: 'list' });
        }}
      />
    );
  }

  const live = lubes.filter((l) => !l.archived);
  const archived = lubes.filter((l) => l.archived);
  const item = (l: LubeRow) => (
    <LubeItem key={l.id} lube={l} cubes={cubesUsing(l.id, cubes)} onOpen={() => setView({ kind: 'edit', id: l.id })} />
  );
  return (
    <>
      <div className="cubes-head">
        <p className="muted tab-intro">
          Your lubes. Put them on cubes from each cube&apos;s page; one lube can be on many cubes.
        </p>
        <button type="button" className="primary" onClick={() => setView({ kind: 'add' })}>
          Add lube
        </button>
      </div>
      {live.length === 0 && <p className="muted">No lubes yet. Add the ones you own.</p>}
      <ul className="cubes-list">{live.map(item)}</ul>
      {archived.length > 0 && (
        <details className="cubes-archived">
          <summary>Archived ({archived.length})</summary>
          <ul className="cubes-list">{archived.map(item)}</ul>
        </details>
      )}
    </>
  );
}

const usedOn = (cubes: readonly CubeRow[]): string =>
  cubes.length === 0 ? 'Not on any cube' : `On ${cubes.map((c) => c.name).join(', ')}`;

const detailOf = (l: LubeRow): string => {
  const m = l.modelId ? findLube(l.modelId) : undefined;
  const brand = l.brand ?? m?.brand;
  return [brand, lubeDetail({ kind: (l.kind ?? m?.kind)!, viscosity: l.viscosity ?? m?.viscosity })].filter(Boolean).join(' · ');
};

function LubeItem({ lube, cubes, onOpen }: { lube: LubeRow; cubes: CubeRow[]; onOpen: () => void }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <li className="cube-item">
      <button type="button" className="cp-open" onClick={onOpen}>
        <span className="cube-name">{lube.name}</span>
        <span className="cube-model">{detailOf(lube) || 'Custom lube'}</span>
        <span className="cube-summary muted">{usedOn(cubes)}</span>
      </button>
      {!asking && (
        <div className="cp-actions" role="group" aria-label={`Actions for ${lube.name}`}>
          <button type="button" onClick={() => void archiveLube(lube.id, !lube.archived)}>
            {lube.archived ? 'Restore' : 'Archive'}
          </button>
          <button type="button" className="danger" onClick={() => setAsking(true)}>
            Delete
          </button>
        </div>
      )}
      {asking && (
        <div className="cp-confirm" role="group" aria-label="Confirm delete">
          <span className="cp-confirm-text">Delete lube? Cubes and solves keep its name.</span>
          <div className="cp-actions">
            <button
              type="button"
              className="danger"
              disabled={busy}
              onClick={() => {
                setBusy(true);
                void deleteLube(lube.id).catch(() => { setBusy(false); setAsking(false); });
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

function LubeEditor({
  lube, cubes, added, onBack, onDelete,
}: { lube: LubeRow; cubes: CubeRow[]; added: boolean; onBack: () => void; onDelete: () => Promise<void> }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const custom = lube.modelId === null;
  const patch = (p: Partial<LubeRow>) => void saveLube({ ...lube, ...p });
  const text = (key: 'brand' | 'viscosity') => (e: React.FocusEvent<HTMLInputElement>) => {
    const v = e.target.value.trim();
    if (v !== (lube[key] ?? '')) patch({ [key]: v || undefined });
  };
  return (
    <>
      <button type="button" className="ghost cp-back" onClick={onBack}>
        Back
      </button>
      <h3 className="cp-title">{lube.name}</h3>
      {added && <p className="cp-notice" role="status">Added to your lubes. Put it on a cube from that cube&apos;s page.</p>}
      <label className="cp-field">
        <span className="setting-label">Name</span>
        <span className="cp-field-control">
          <input
            type="text"
            defaultValue={lube.name}
            onBlur={(e) => {
              const v = e.target.value.trim();
              if (v && v !== lube.name) patch({ name: v });
              else e.target.value = lube.name;
            }}
          />
        </span>
      </label>
      {custom ? (
        <>
          <label className="cp-field">
            <span className="setting-label">Brand</span>
            <span className="cp-field-control"><input type="text" defaultValue={lube.brand ?? ''} onBlur={text('brand')} /></span>
          </label>
          <label className="cp-field">
            <span className="setting-label">Type</span>
            <span className="cp-field-control">
              <Select className="select-fill" label="Type" value={lube.kind ?? 'other'} options={LUBE_KINDS.map((k) => ({ value: k, label: KIND_LABELS[k] }))} onChange={(v) => patch({ kind: v as LubeKind })} />
            </span>
          </label>
          <label className="cp-field">
            <span className="setting-label">Viscosity</span>
            <span className="cp-field-control"><input type="text" defaultValue={lube.viscosity ?? ''} placeholder="e.g. 37, 5 wt, light" onBlur={text('viscosity')} /></span>
          </label>
        </>
      ) : (
        <p className="muted cp-hint">{detailOf(lube)}</p>
      )}
      <label className="cp-field">
        <span className="setting-label">Notes</span>
        <span className="cp-field-control">
          <textarea
            rows={3}
            defaultValue={lube.notes ?? ''}
            onBlur={(e) => {
              if (e.target.value !== (lube.notes ?? '')) patch({ notes: e.target.value || undefined });
            }}
          />
        </span>
      </label>
      <h4 className="cp-sub">Used on</h4>
      {cubes.length === 0 ? <p className="muted">Not on any cube.</p> : <ul className="lube-cubes">{cubes.map((c) => <li key={c.id}>{c.name}</li>)}</ul>}
      <div className="cp-actions cp-delete-row">
        <button type="button" onClick={() => void archiveLube(lube.id, !lube.archived)}>
          {lube.archived ? 'Restore' : 'Archive'}
        </button>
        {!asking ? (
          <button type="button" className="danger" onClick={() => setAsking(true)}>
            Delete lube
          </button>
        ) : (
          <span className="cp-confirm cp-confirm-inline" role="group" aria-label="Confirm delete">
            <span className="cp-confirm-text">Delete lube? Cubes and solves keep its name.</span>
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
        )}
      </div>
    </>
  );
}

/** Search the catalogue (or add a custom lube) and create the lube row; calls `onPick` with it. */
export function LubePicker({ onPick, onCancel }: { onPick: (row: LubeRow) => void; onCancel: () => void }) {
  const [query, setQuery] = useState('');
  const [other, setOther] = useState(false);
  const [name, setName] = useState('');
  const [brand, setBrand] = useState('');
  const [kind, setKind] = useState<LubeKind>('silicone');
  const [viscosity, setViscosity] = useState('');
  const results = useMemo(() => searchLubes(query).slice(0, 60), [query]);

  const [sel, setSel] = useState<LubeModel | null>(null);
  const [busy, setBusy] = useState(false);
  const add = async (row: LubeRow) => {
    setBusy(true);
    try {
      await saveLube(row);
      onPick(row);
    } finally {
      setBusy(false);
    }
  };
  const pickModel = (m: LubeModel) => void add(lubeFromModel(m, newId(), Date.now()));
  const createOther = () =>
    void add(
      newLube({
        name: name.trim() || brand.trim() || 'My lube',
        ...(brand.trim() && { brand: brand.trim() }),
        kind,
        ...(viscosity.trim() && { viscosity: viscosity.trim() }),
      }),
    );

  if (other) {
    return (
      <div className="lube-picker" role="group" aria-label="Custom lube">
        <label className="cp-field">
          <span className="setting-label">Name</span>
          <span className="cp-field-control"><input type="text" autoFocus value={name} placeholder="e.g. Homemade 3k" onChange={(e) => setName(e.target.value)} /></span>
        </label>
        <label className="cp-field">
          <span className="setting-label">Brand</span>
          <span className="cp-field-control"><input type="text" value={brand} onChange={(e) => setBrand(e.target.value)} /></span>
        </label>
        <label className="cp-field">
          <span className="setting-label">Type</span>
          <span className="cp-field-control">
            <Select className="select-fill" label="Type" value={kind} options={LUBE_KINDS.map((k) => ({ value: k, label: KIND_LABELS[k] }))} onChange={(v) => setKind(v as LubeKind)} />
          </span>
        </label>
        <label className="cp-field">
          <span className="setting-label">Viscosity</span>
          <span className="cp-field-control"><input type="text" value={viscosity} placeholder="e.g. 37, 5 wt, light" onChange={(e) => setViscosity(e.target.value)} /></span>
        </label>
        <div className="button-row">
          <button type="button" className="primary" onClick={createOther}>Add to my lubes</button>
          <button type="button" onClick={() => setOther(false)}>Back to list</button>
        </div>
      </div>
    );
  }
  const chosen = sel && results.some((m) => m.id === sel.id) ? sel : null;
  return (
    <div className="lube-picker" role="group" aria-label="Pick a lube">
      <input
        type="search"
        className="cp-search"
        aria-label="Search lubes"
        placeholder="Search by brand or name"
        value={query}
        autoFocus
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className="cp-results lube-results">
        {results.map((m) => (
          <button
            type="button"
            key={m.id}
            className={`cp-pick${chosen?.id === m.id ? ' is-picked' : ''}`}
            aria-pressed={chosen?.id === m.id}
            title={`${lubeLabel(m)}: ${lubeDetail(m)}. ${VISCOSITY_LEGEND}`}
            onClick={() => setSel(m)}
          >
            <span>{lubeLabel(m)}</span>
            <span className="muted cp-pick-detail">{lubeDetail(m)}</span>
          </button>
        ))}
        {results.length === 0 && <p className="muted cp-hint">No match in the catalogue.</p>}
      </div>
      <p className="muted lube-legend">{VISCOSITY_LEGEND}</p>
      {chosen ? (
        <div className="lube-confirm" role="group" aria-label="Add the selected lube">
          <span className="lube-confirm-text">
            <strong>{lubeLabel(chosen)}</strong>
            <span className="muted">{lubeDetail(chosen)}</span>
            {chosen.notes && <span className="muted">{chosen.notes}</span>}
          </span>
          <button type="button" className="primary" disabled={busy} onClick={() => pickModel(chosen)}>
            Add to my lubes
          </button>
        </div>
      ) : (
        <p className="muted lube-legend">Pick a lube from the list, then add it to your lubes.</p>
      )}
      <div className="cp-actions">
        <button type="button" onClick={() => setOther(true)}>Other lube…</button>
        <button type="button" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}
