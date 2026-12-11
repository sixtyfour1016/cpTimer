import type { SolveRow } from '../data/db.js';

type RelabelStatus = NonNullable<SolveRow['povRelabelStatus']>;

export function ReconstructionStatusNotices({ status }: { status?: RelabelStatus }) {
  if (!status) return null;
  const { mode, fallbackMoveIndices } = status;
  return <>
    {mode === 'notation-inferred' && <p className="muted recon-orient" role="status">Standard last-layer notation was inferred from the saved turns because pose evidence was weak; the cube replay and virtual pose still use the saved transitions and camera track.</p>}
    {(mode === 'pose-fallback' || mode === 'legacy-replayed') && fallbackMoveIndices.length > 0 && <p className="muted recon-orient" role="status">The notation reused the last reliably confirmed grip for {fallbackMoveIndices.length} move label{fallbackMoveIndices.length === 1 ? '' : 's'}.</p>}
    {mode === 'legacy' && <p className="muted recon-orient" role="status">This older reconstruction has no saved canonical transitions. Its existing moves were preserved and could not be relabeled.</p>}
    {mode === 'legacy-replayed' && <p className="muted recon-orient" role="status">Relabeled only from the saved move notation, not recovered from video. Historical merging may have removed intermediate turns; those were not reconstructed.</p>}
  </>;
}
