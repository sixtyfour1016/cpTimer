import type { Orientation } from '../cube3d/pov.js';
import { useLiveTilt } from '../cube3d/liveTilt.js';
import { useEffect, useRef } from 'react';
import type { EventId } from '@cube/timer';
import { eventDef } from '../events.js';
import type { PreviewMode } from '../data/settings.js';
import { DEFAULT_APPEARANCE_CUBE, type CubeAppearance } from '../cube/appearance.js';
import { CubeNet } from './CubeNet.js';
import { CubeView } from '../cube3d/CubeView.js';

interface Props {
  event: EventId;
  scramble: string | null;
  mode: PreviewMode;
  appearance?: CubeAppearance;
  /** 3x3 in 3D only: the real cube to tilt with. Followed here, so its 60 a second updates redraw only the preview. */
  follow?: LiveFollow;
  calibration?: { ready: boolean; open: () => void };
}

export interface LiveFollow {
  /** The cube's latest pose from the camera (a new object for each reading). */
  pose: { q: Orientation; tMs: number } | undefined;
  /** The Cuber POV calibration for this camera, or null to follow movement relative to the first pose. */
  transform: Orientation | null;
  enabled: boolean;
}

const NO_MOVES: readonly never[] = [];

/**
 * The scrambled puzzle, drawn by cubing.js's <twisty-player>. The player is
 * loaded on first use (it is the largest dependency) and reused across
 * scrambles; only its setup alg changes.
 */
export function ScramblePreview(props: Props) {
  // The plain 3x3 is drawn by our own renderers so it honours the cube colours.
  if (eventDef(props.event).puzzle === '3x3x3') {
    const { scramble, mode } = props;
    const appearance = props.appearance ?? DEFAULT_APPEARANCE_CUBE;
    return (
      <div className={props.calibration ? 'preview-with-calibration' : 'preview-layout'}>
        <div className="preview" aria-label={`Scramble preview, ${mode}`} role="img">
          {mode === '2D' ? (
            <CubeNet scramble={scramble} appearance={appearance} />
          ) : (
            <LiveCubeView scramble={scramble ?? ''} appearance={appearance} follow={props.follow} />
          )}
        </div>
        {props.calibration && <div className="preview-calibration-controls">
          <button type="button" className="ghost" onClick={props.calibration.open}>
            {props.calibration.ready ? 'Recalibrate cube view' : 'Calibrate cube view'}
          </button>
        </div>}
      </div>
    );
  }
  return <TwistyPreview {...props} />;
}

function LiveCubeView({ scramble, appearance, follow }: { scramble: string; appearance: CubeAppearance; follow?: LiveFollow }) {
  const rotation = useLiveTilt(follow?.pose, scramble || null, follow?.transform ?? null, Boolean(follow?.enabled));
  return <CubeView scramble={scramble} moves={NO_MOVES} timeMs={0} appearance={appearance} rotation={rotation} />;
}

function TwistyPreview({ event, scramble, mode }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const player = useRef<import('cubing/twisty').TwistyPlayer | null>(null);
  // The player loads asynchronously; it must start from the scramble current at that moment.
  const latest = useRef(scramble);
  latest.current = scramble;
  const puzzle = eventDef(event).puzzle;

  useEffect(() => {
    let cancelled = false;
    void import('cubing/twisty').then(({ TwistyPlayer }) => {
      if (cancelled || !host.current) return;
      const p = new TwistyPlayer({
        puzzle: puzzle as never,
        visualization: mode,
        background: 'none',
        controlPanel: 'none',
        hintFacelets: 'none',
        experimentalDragInput: mode === '3D' ? 'auto' : 'none',
      });
      p.style.width = '100%';
      p.style.height = '100%';
      host.current.replaceChildren(p);
      player.current = p;
      p.experimentalSetupAlg = latest.current ?? '';
    });
    return () => {
      cancelled = true;
      player.current = null;
      host.current?.replaceChildren();
    };
    // Rebuild only when the puzzle or visualization changes, not per scramble.
  }, [puzzle, mode]);

  useEffect(() => {
    if (player.current) player.current.experimentalSetupAlg = scramble ?? '';
  }, [scramble]);

  return <div className="preview" ref={host} aria-label={`Scramble preview, ${mode}`} role="img" />;
}
