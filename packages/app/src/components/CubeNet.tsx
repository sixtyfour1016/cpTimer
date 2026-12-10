import { useMemo } from 'react';
import type { CubeAppearance, CubeFace } from '../cube/appearance.js';
import './CubeNet.css';
import { NET_COLS, NET_ROWS, netFaceOrigins, netFacelets, netStickers } from './net-model.js';

interface Props {
  scramble: string | null;
  appearance: CubeAppearance;
  className?: string;
}

const STICKERS = netStickers();
const FACES = netFaceOrigins();
const PAD = 0.3;
const GAP = 0.08;

/** The scrambled 3x3 as a flat cross-shaped net, coloured from the cube appearance. */
export function CubeNet({ scramble, appearance, className }: Props) {
  const facelets = useMemo(() => netFacelets(scramble), [scramble]);
  const { palette, body } = appearance;
  return (
    <svg
      className={className ? `cube-net ${className}` : 'cube-net'}
      viewBox={`${-PAD} ${-PAD} ${NET_COLS + 2 * PAD} ${NET_ROWS + 2 * PAD}`}
      preserveAspectRatio="xMidYMid meet"
      aria-hidden="true"
    >
      {FACES.map((f) => (
        <rect key={f.face} x={f.x - 0.06} y={f.y - 0.06} width={3.12} height={3.12} rx={0.22} fill={body} />
      ))}
      {STICKERS.map((s) => (
        <rect
          key={s.index}
          x={s.x + GAP}
          y={s.y + GAP}
          width={1 - 2 * GAP}
          height={1 - 2 * GAP}
          rx={0.16}
          fill={palette[facelets[s.index] as CubeFace]}
        />
      ))}
    </svg>
  );
}
