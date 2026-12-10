import { useState } from 'react';
import { db, type SolveRow, type VideoRow } from '../data/db.js';
import { combine, poseAt, type Orientation } from '../cube3d/pov.js';
import { importStandaloneReconstruction } from './reconstruction-import.js';

interface Props {
  solve: SolveRow;
  video: VideoRow;
  startPose?: Orientation;
}

interface PendingImport {
  text: string;
  moves: number;
  orientation: string;
}

const MAX_IMPORT_BYTES = 2 * 1024 * 1024;

/** Optional, user-initiated importer for the published standalone reconstructor v0.1.0. */
export function StandaloneReconstructionImport({ solve, video, startPose }: Props) {
  const [pending, setPending] = useState<PendingImport | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const choose = async (file?: File) => {
    setPending(null);
    setMessage('');
    if (!file) return;
    if (!startPose) {
      setMessage('Set and save this solve’s Cuber POV before importing.');
      return;
    }
    if (file.size > MAX_IMPORT_BYTES) {
      setMessage('Result file is too large (maximum 2 MiB).');
      return;
    }
    try {
      const text = await file.text();
      const parsed = importStandaloneReconstruction(text, solve.scramble, startPose, video.markers.startMs, video.markers.durationMs);
      setPending({ text, moves: parsed.moves.length, orientation: `${parsed.orientation.top} up · ${parsed.orientation.front} toward you` });
      setMessage('Verified against this solve and recording. Review, then choose Attach.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    }
  };

  const attach = async () => {
    if (!pending || busy) return;
    setBusy(true);
    setMessage('');
    try {
      const latest = await db.solves.get(solve.id);
      const latestVideo = await db.videos.get(solve.id);
      if (!latest || !latestVideo) throw new Error('Solve or saved recording no longer exists');
      if (latest.scramble !== solve.scramble) throw new Error('Solve scramble changed; select the result again');
      const latestPose = poseOf(latest);
      if (!latestPose) throw new Error('Starting Cuber POV is no longer available');
      const verified = importStandaloneReconstruction(
        pending.text, latest.scramble, latestPose, latestVideo.markers.startMs, latestVideo.markers.durationMs,
      );
      if (verified.moves.length !== pending.moves) throw new Error('Result changed after review; select it again');
      const previous = JSON.stringify(latest.reconstruction ?? null);
      if (latest.reconstruction && !window.confirm('This solve already has a reconstruction. Replace it with the verified imported result?')) return;

      await db.transaction('rw', db.solves, db.videos, async () => {
        const current = await db.solves.get(solve.id);
        const currentVideo = await db.videos.get(solve.id);
        if (!current || !currentVideo) throw new Error('Solve or saved recording no longer exists');
        if (current.scramble !== latest.scramble || JSON.stringify(current.reconstruction ?? null) !== previous
          || currentVideo.markers.startMs !== latestVideo.markers.startMs
          || currentVideo.markers.durationMs !== latestVideo.markers.durationMs) {
          throw new Error('Solve or reconstruction changed during import; select the result again');
        }
        const currentPose = poseOf(current);
        if (!currentPose) throw new Error('Starting Cuber POV is no longer available');
        const checked = importStandaloneReconstruction(
          pending.text, current.scramble, currentPose, currentVideo.markers.startMs, currentVideo.markers.durationMs,
        );
        await db.solves.update(solve.id, {
          reconstruction: { source: 'video', moves: checked.moves, videoStartMs: checked.videoStartMs },
        });
      });
      setPending(null);
      setMessage(`Attached ${pending.moves} verified moves (${pending.orientation}).`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="solve-recon standalone-import">
      <label>
        Import verified reconstructor JSON
        <input
          type="file"
          accept="application/json,.json"
          disabled={busy || !startPose}
          onChange={(event) => void choose(event.currentTarget.files?.[0])}
        />
      </label>
      {pending && <button type="button" className="ghost" disabled={busy} onClick={() => void attach()}>Attach {pending.moves} moves</button>}
      {message && <span role="status">{message}</span>}
      {!startPose && <span className="muted">Set Cuber POV first to validate the file’s initial orientation.</span>}
    </div>
  );
}

function poseOf(solve: SolveRow): Orientation | undefined {
  if (solve.cuberPov) return solve.cuberPov;
  const cameraPose = solve.cameraPoses && poseAt(solve.cameraPoses, 0);
  return cameraPose && solve.povTransform ? combine(solve.povTransform, cameraPose) : undefined;
}
