import { CUBE_FACES, DEFAULT_APPEARANCE_CUBE, PRESETS, withColour, withPreset, type CubeAppearance, type CubeModel } from '../cube/appearance.js';
import { CubeView } from '../cube3d/CubeView.js';
import './CubeAppearanceEditor.css';

const SAMPLE = "R U R' U' F2 D L2";
const NO_MOVES: never[] = [];
const MODELS: ReadonlyArray<readonly [CubeModel, string]> = [['speedcube', 'Speedcube'], ['classic', 'Classic']];

const FACE_NAMES = { U: 'Up', R: 'Right', F: 'Front', D: 'Down', L: 'Left', B: 'Back' } as const;

/** Settings > Virtual cube: preset, per-face colours, body colour and 3D model, with a live preview. */
export function CubeAppearanceEditor({ value, onChange }: { value: CubeAppearance; onChange: (c: CubeAppearance) => void }) {
  const isStandard = value.preset === 'standard' && value.body === DEFAULT_APPEARANCE_CUBE.body && value.model === DEFAULT_APPEARANCE_CUBE.model;
  return (
    <section className="cube-editor" aria-label="Cube appearance">
      <h3 className="cube-editor-title">Cube</h3>
      <div className="cube-editor-grid">
        <div className="cube-editor-preview">
          <CubeView className="cube-editor-cube" scramble={SAMPLE} moves={NO_MOVES} timeMs={0} appearance={value} />
        </div>
        <div className="cube-editor-controls">
          <div className="ca-presets" role="radiogroup" aria-label="Colour preset">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                role="radio"
                className="ca-chip"
                aria-checked={value.preset === p.id}
                onClick={() => onChange(withPreset(value, p.id))}
              >
                <span className="ca-dots" aria-hidden="true">
                  {CUBE_FACES.map((f) => <i key={f} style={{ background: p.palette[f] }} />)}
                </span>
                {p.name}
              </button>
            ))}
            <button
              type="button"
              role="radio"
              className="ca-chip ca-custom"
              aria-checked={value.preset === 'custom'}
              disabled={value.preset !== 'custom'}
            >
              Custom
            </button>
          </div>
          <div className="ca-colours">
            {CUBE_FACES.map((f) => (
              <label key={f} className="accent-picker ca-picker" title={`${FACE_NAMES[f]} face`}>
                <input
                  type="color"
                  aria-label={`${FACE_NAMES[f]} (${f}) colour`}
                  value={value.palette[f]}
                  onChange={(e) => onChange(withColour(value, f, e.target.value))}
                />
                <span className="ca-face">{f}</span>
                <code className="accent-hex">{value.palette[f].toUpperCase()}</code>
              </label>
            ))}
            <label className="accent-picker ca-picker" title="Plastic between the stickers">
              <input
                type="color"
                aria-label="Body colour"
                value={value.body}
                onChange={(e) => onChange({ ...value, body: e.target.value })}
              />
              <span className="ca-face">Body</span>
              <code className="accent-hex">{value.body.toUpperCase()}</code>
            </label>
          </div>
          <div className="ca-bottom">
            <div className="segmented" role="radiogroup" aria-label="3D model" data-count={2}>
              {MODELS.map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={value.model === m}
                  aria-pressed={value.model === m}
                  onClick={() => onChange({ ...value, model: m })}
                >
                  {label}
                </button>
              ))}
            </div>
            <button type="button" className="ghost" disabled={isStandard} onClick={() => onChange(DEFAULT_APPEARANCE_CUBE)}>
              Reset
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
