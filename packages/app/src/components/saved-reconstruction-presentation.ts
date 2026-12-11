import { legacyMovesToCanonicalPath, relabelCanonicalPath, type RelabeledCanonicalPath } from '../camera/canonical-pov.js';
import type { SolveRow } from '../data/db.js';

export interface SavedReconstructionPresentation {
  result: RelabeledCanonicalPath;
  moves: RelabeledCanonicalPath['moves'];
  status: NonNullable<SolveRow['povRelabelStatus']>;
}

/** Recompute presentation from a saved canonical path; never trust cached display labels/status. */
export function deriveSavedReconstructionPresentation(
  solve: SolveRow,
  startMs: number,
  ownAlgs: readonly { caseId: string; alg: string }[],
): SavedReconstructionPresentation | undefined {
  if (!solve.reconstruction || solve.reconstruction.source !== 'video') return undefined;
  // Rows with a separate notation override but no canonical source are user/import data, not a cache.
  if (solve.notationMoves && !solve.canonicalVideoPath) return undefined;
  const canonical = solve.canonicalVideoPath
    ?? legacyMovesToCanonicalPath(solve.scramble, solve.reconstruction.moves, startMs)?.path;
  if (!canonical) return undefined;
  const result = relabelCanonicalPath(
    solve.scramble,
    canonical,
    solve.cameraPoses ?? [],
    solve.cuberPov,
    solve.povTransform,
    0.9,
    startMs,
    ownAlgs,
  );
  if (!result.replaySolved) return undefined;
  const mode = result.notationInferred ? 'notation-inferred'
    : canonical.origin === 'saved-legacy-notation' ? 'legacy-replayed'
      : result.poseFallbackMoveIndices.length ? 'pose-fallback' : 'current';
  return {
    result,
    moves: result.notationMoves ?? result.moves,
    status: { mode, fallbackMoveIndices: result.poseFallbackMoveIndices },
  };
}
