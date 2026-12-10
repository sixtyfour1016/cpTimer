import { useEffect, useState } from 'react';
import { CubeView } from '../cube3d/CubeView.js';
import { CENTRE_COLOUR, DEFAULT_START, dragPose, gripOf, rollPose, type Orientation } from '../cube3d/pov.js';
import type { CubeAppearance } from '../cube/appearance.js';
import type { VideoRow } from '../data/db.js';

interface Props {
  video: VideoRow;
  scramble: string;
  initial?: Orientation;
  appearance?: CubeAppearance;
  onCancel: () => void;
  onSave: (q: Orientation, reconstruct: boolean) => Promise<void>;
  canReconstruct: boolean;
}
const NO_MOVES = [] as const;

export function CuberPovSetup({ video, scramble, initial, appearance, onCancel, onSave, canReconstruct }: Props) {
  const [q, setQ] = useState(initial ?? DEFAULT_START);
  const [url, setUrl] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const url = URL.createObjectURL(video.blob);
    setUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [video]);
  const { top, front } = gripOf(q);
  const save = async (reconstruct: boolean) => {
    setSaving(true);
    setError('');
    try { await onSave(q, reconstruct); }
    catch { setError('Could not save the starting pose.'); setSaving(false); }
  };
  return (
    <section className="pov-setup" aria-label="Set starting Cuber POV">
      <strong>Set starting Cuber POV</strong>
      <p className="muted">The video is paused at timer start. Rotate the scrambled cube to match what you saw, including the tilt. Don’t match the recording camera.</p>
      <div className="pov-setup-stage">
        {url && <video src={url} preload="auto" muted playsInline aria-label="Recording at timer start"
          onLoadedMetadata={({ currentTarget: el }) => {
            el.currentTime = video.markers.startMs / 1000;
          }} />}
        <div className="pov-setup-cube" tabIndex={0} aria-label="Rotate the starting cube with arrow keys or drag"
          onKeyDown={(e) => {
            const movement = { ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, -8], ArrowDown: [0, 8] }[e.key];
            if (!movement) return;
            e.preventDefault();
            setQ((p) => dragPose(p, movement[0]!, movement[1]!));
          }}>
          <CubeView scramble={scramble} moves={NO_MOVES} timeMs={0} rotation={q} onRotate={setQ} appearance={appearance} />
        </div>
      </div>
      <div className="pov-setup-controls">
        <output>{CENTRE_COLOUR[top]} up · {CENTRE_COLOUR[front]} toward you</output>
        <button type="button" className="ghost" onClick={() => setQ((p) => rollPose(p, 5))}>Roll left</button>
        <button type="button" className="ghost" onClick={() => setQ((p) => rollPose(p, -5))}>Roll right</button>
        <button type="button" className="ghost" onClick={() => setQ(initial ?? DEFAULT_START)}>Reset pose</button>
      </div>
      <div className="pov-setup-controls">
        <button type="button" className="ghost" onClick={onCancel} disabled={saving}>Cancel</button>
        <button type="button" onClick={() => void save(false)} disabled={saving}>Save POV</button>
        {canReconstruct && <button type="button" onClick={() => void save(true)} disabled={saving}>Save and reconstruct</button>}
      </div>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
