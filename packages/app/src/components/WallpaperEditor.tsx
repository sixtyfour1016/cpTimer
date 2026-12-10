import { useRef, useState, type CSSProperties } from 'react';
import { saveWallpaperImage } from '../data/db.js';
import {
  BLUR_MAX,
  DEFAULT_WALLPAPER,
  DIM_MAX,
  FITS,
  IMAGE_ACCEPT,
  INTENSITY_RANGE,
  KINDS,
  PRESETS,
  SPEED_RANGE,
  imageError,
  withPreset,
  type Wallpaper,
} from '../wallpaper/model.js';
import { useWallpaperUrl } from './Wallpaper.js';
import './CubeAppearanceEditor.css';
import './WallpaperEditor.css';

function Range({ label, value, min, max, step, format, onChange }: { label: string; value: number; min: number; max: number; step: number; format: (v: number) => string; onChange: (v: number) => void }) {
  return (
    <div className="wp-row">
      <span className="wp-label">{label}</span>
      <div className="slider">
        <input
          type="range"
          aria-label={label}
          min={min}
          max={max}
          step={step}
          value={value}
          style={{ '--pct': `${((value - min) / (max - min)) * 100}%` } as CSSProperties}
          onChange={(e) => onChange(Number(e.target.value))}
        />
        <output aria-live="off">{format(value)}</output>
      </div>
    </div>
  );
}

function Colour({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="accent-picker ca-picker" title={label}>
      <input type="color" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} />
      <span className="ca-face">{label}</span>
      <code className="accent-hex">{value.toUpperCase()}</code>
    </label>
  );
}

/** Settings > Appearance > Wallpaper: none, gradient, uploaded picture or animation behind the app. Changes apply live. */
/**
 * Pictures are never deleted here: a replaced or removed one stays until the next start
 * (pruneWallpapers), so Undo can bring it back.
 */
export function WallpaperEditor({ value, onChange, onUndoable }: { value: Wallpaper; onChange: (w: Wallpaper) => void; onUndoable?: (message: string, undo: () => void) => void }) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const { url, missing } = useWallpaperUrl(value.image?.id);
  const isDefault = JSON.stringify(value) === JSON.stringify(DEFAULT_WALLPAPER);
  const set = (patch: Partial<Wallpaper>) => onChange({ ...value, ...patch });
  const anim = value.animated;
  const setAnim = (patch: Partial<Wallpaper['animated']>) => set({ animated: { ...anim, ...patch } });

  const upload = async (file: File | undefined) => {
    if (!file) return;
    const problem = imageError(file);
    setError(problem);
    if (problem) return;
    try {
      const id = await saveWallpaperImage(file);
      onChange({ ...value, kind: 'image', image: { id, fit: value.image?.fit ?? 'cover' } });
    } catch {
      setError('Could not save that picture.');
    }
  };
  const remove = () => {
    const before = value;
    const { image: _gone, ...rest } = value;
    onChange({ ...rest, kind: 'none' });
    setError(null);
    onUndoable?.('Wallpaper picture removed', () => onChange(before));
  };
  const reset = () => {
    const before = value;
    setError(null);
    onChange(DEFAULT_WALLPAPER);
    onUndoable?.('Wallpaper back to defaults', () => onChange(before));
  };

  return (
    <section className="cube-editor wp-editor" aria-label="Wallpaper">
      <h3 className="cube-editor-title">Wallpaper</h3>
      <div className="wp-body">
        <div className="ca-presets" role="radiogroup" aria-label="Wallpaper type">
          {KINDS.map(([k, label]) => (
            <button key={k} type="button" role="radio" className="ca-chip" aria-checked={value.kind === k} onClick={() => set({ kind: k })}>
              {label}
            </button>
          ))}
        </div>

        {value.kind === 'none' && <p className="muted wp-note">The theme's own background is used.</p>}

        {value.kind === 'gradient' && (
          <>
            <div className="ca-colours wp-colours">
              <Colour label="From" value={value.gradient.from} onChange={(from) => set({ gradient: { ...value.gradient, from } })} />
              <Colour label="To" value={value.gradient.to} onChange={(to) => set({ gradient: { ...value.gradient, to } })} />
            </div>
            <Range label="Angle" value={value.gradient.angle} min={0} max={360} step={5} format={(v) => `${v}°`} onChange={(angle) => set({ gradient: { ...value.gradient, angle } })} />
          </>
        )}

        {value.kind === 'image' && (
          <>
            <div className="wp-image">
              <div className="wp-thumb" data-empty={!url}>
                {url ? <img src={url} alt="Wallpaper preview" /> : <span>{missing ? 'Picture not on this device' : 'No picture'}</span>}
              </div>
              <div className="wp-image-actions">
                <input
                  ref={fileInput}
                  type="file"
                  className="visually-hidden"
                  accept={IMAGE_ACCEPT}
                  aria-label="Wallpaper picture file"
                  onChange={(e) => {
                    void upload(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
                <button type="button" onClick={() => fileInput.current?.click()}>
                  {value.image ? 'Replace picture' : 'Upload picture'}
                </button>
                {value.image && (
                  <button type="button" className="ghost" onClick={() => void remove()}>
                    Remove
                  </button>
                )}
                <span className="muted wp-note">PNG, JPEG, WebP, GIF or AVIF, up to 8 MB. It stays on this device and is not part of backups.</span>
              </div>
            </div>
            {error && (
              <p className="wp-error" role="alert">
                {error}
              </p>
            )}
            {value.image && (
              <div className="wp-row">
                <span className="wp-label">Fit</span>
                <div className="segmented" role="radiogroup" aria-label="Picture fit" data-count={3}>
                  {FITS.map(([f, label]) => (
                    <button
                      key={f}
                      type="button"
                      role="radio"
                      aria-checked={value.image!.fit === f}
                      aria-pressed={value.image!.fit === f}
                      onClick={() => set({ image: { ...value.image!, fit: f } })}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </>
        )}

        {value.kind === 'animated' && (
          <>
            <div className="ca-presets" role="radiogroup" aria-label="Animation">
              {PRESETS.map((p) => (
                <button key={p.id} type="button" role="radio" className="ca-chip" aria-checked={anim.preset === p.id} onClick={() => onChange(withPreset(value, p.id))}>
                  {p.name}
                </button>
              ))}
            </div>
            <Range label="Speed" value={anim.speed} min={SPEED_RANGE[0]} max={SPEED_RANGE[1]} step={0.05} format={(v) => `${v.toFixed(2)}×`} onChange={(speed) => setAnim({ speed })} />
            <Range label="Intensity" value={anim.intensity} min={INTENSITY_RANGE[0]} max={INTENSITY_RANGE[1]} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onChange={(intensity) => setAnim({ intensity })} />
            <div className="ca-colours wp-colours">
              <Colour label="Base" value={anim.colours[0]} onChange={(c) => setAnim({ colours: [c, anim.colours[1], anim.colours[2]] })} />
              <Colour label="Accent" value={anim.colours[1]} onChange={(c) => setAnim({ colours: [anim.colours[0], c, anim.colours[2]] })} />
              <Colour label="Second" value={anim.colours[2] ?? anim.colours[1]} onChange={(c) => setAnim({ colours: [anim.colours[0], anim.colours[1], c] })} />
            </div>
          </>
        )}

        {value.kind !== 'none' && (
          <>
            <Range label="Dim" value={value.dim} min={0} max={DIM_MAX} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onChange={(dim) => set({ dim })} />
            <Range label="Blur" value={value.blur} min={0} max={BLUR_MAX} step={1} format={(v) => `${v}px`} onChange={(blur) => set({ blur })} />
          </>
        )}
        {value.kind === 'animated' && (
          <div className="wp-row">
            <span className="wp-label">Pause while solving</span>
            <button type="button" role="switch" aria-checked={value.pauseWhileSolving} aria-label="Pause while solving" className="switch" onClick={() => set({ pauseWhileSolving: !value.pauseWhileSolving })}>
              <span className="switch-thumb" />
            </button>
          </div>
        )}
        <div className="ca-bottom">
          <button type="button" className="ghost" disabled={isDefault} onClick={() => void reset()}>
            Reset
          </button>
        </div>
      </div>
    </section>
  );
}
