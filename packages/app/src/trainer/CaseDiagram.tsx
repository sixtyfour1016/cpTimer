/**
 * Case pictures drawn from the cube state, as cubers know them: a top-down
 * last-layer view for OLL (yellow or not) and PLL (side colours), and a
 * three-face view for F2L that shows only the pair, the centres and the
 * solved first layers.
 *
 * Drawn with the white cross down and green in front; the case state has
 * the cross on D, so facelet letters map to those colours.
 */
import { memo, useMemo } from 'react';
import { CORNER_FACELETS, CP, EDGE_FACELETS, EP, toFacelets, type CubieState } from '@cube/engine';
import { stateOfAlg, type CaseDef } from '@cube/trainer';

// The user's cube colours (App sets --cube-U… from Settings › Cube colours), turned so yellow is up:
// a case's U is the palette's D, its R the palette's L, and so on (a z2 turn).
const COLOUR: Record<string, string> = {
  U: 'var(--cube-D, #ffd500)',
  D: 'var(--cube-U, #ffffff)',
  F: 'var(--cube-F, #009b48)',
  B: 'var(--cube-B, #0046ad)',
  R: 'var(--cube-L, #ff6a00)',
  L: 'var(--cube-R, #c41e3a)',
};
/** "Don't care" stickers: a shade of the theme, not a fixed grey. */
const GREY = 'color-mix(in srgb, var(--text) 22%, var(--panel))';

interface Props {
  def: CaseDef;
  /** Draw this state instead of the reference case (e.g. a drill's actual state). */
  state?: CubieState;
  size?: number;
}

export const CaseDiagram = memo(function CaseDiagram({ def, state, size = 96 }: Props) {
  const s = useMemo(() => state ?? stateOfAlg(def.alg), [def, state]);
  return def.set === 'f2l' ? <PairView state={s} size={size} /> : <LastLayer state={s} set={def.set} size={size} />;
});

function LastLayer({ state, set, size }: { state: CubieState; set: 'oll' | 'pll'; size: number }) {
  const f = toFacelets(state);
  const fill = (i: number) => (set === 'oll' ? (f[i] === 'U' ? COLOUR.U : GREY) : COLOUR[f[i]!]!);
  const cell = 26;
  const gap = 3;
  const strip = 9;
  const o = strip + gap * 2;
  const sq = (i: number, x: number, y: number) => (
    <rect key={i} x={x} y={y} width={cell} height={cell} rx={4} style={{ fill: fill(i) }} />
  );
  const top: number[] = [47, 46, 45];
  const right: number[] = [11, 10, 9];
  const bottom: number[] = [18, 19, 20];
  const left: number[] = [36, 37, 38];
  const span = 3 * cell + 2 * gap;
  const total = span + 2 * o;
  return (
    <svg viewBox={`0 0 ${total} ${total}`} width={size} height={size} aria-hidden="true">
      {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => sq(i, o + (i % 3) * (cell + gap), o + Math.floor(i / 3) * (cell + gap)))}
      {top.map((i, k) => (
        <rect key={i} x={o + k * (cell + gap)} y={gap} width={cell} height={strip} rx={3} style={{ fill: fill(i) }} />
      ))}
      {bottom.map((i, k) => (
        <rect key={i} x={o + k * (cell + gap)} y={o + span + gap} width={cell} height={strip} rx={3} style={{ fill: fill(i) }} />
      ))}
      {left.map((i, k) => (
        <rect key={i} x={gap} y={o + k * (cell + gap)} width={strip} height={cell} rx={3} style={{ fill: fill(i) }} />
      ))}
      {right.map((i, k) => (
        <rect key={i} x={o + span + gap} y={o + k * (cell + gap)} width={strip} height={cell} rx={3} style={{ fill: fill(i) }} />
      ))}
    </svg>
  );
}

const COS = Math.cos(Math.PI / 6);
/** Isometric projection; u to the right (R), v towards the front (F), y up. */
const project = (u: number, v: number, y: number): [number, number] => [(u - v) * COS, (u + v) / 2 - y];

function PairView({ state, size }: { state: CubieState; size: number }) {
  const f = toFacelets(state);
  const p = state.subarray(CP, CP + 8).indexOf(4);
  const q = state.subarray(EP, EP + 12).indexOf(8);
  const pair = new Set<number>([...CORNER_FACELETS[p]!, ...EDGE_FACELETS[q]!]);
  // Visible facelets: U layer pieces other than the pair are grey; the rest shows its colour.
  const fill = (i: number) => {
    if (pair.has(i)) return COLOUR[f[i]!]!;
    const face = Math.floor(i / 9);
    const k = i % 9;
    if (k === 4) return COLOUR[f[i]!]!;
    const inULayer = face === 0 || k < 3;
    return inULayer ? GREY : COLOUR[f[i]!]!;
  };
  const polys: { i: number; pts: [number, number][] }[] = [];
  for (let k = 0; k < 9; k++) {
    const r = Math.floor(k / 3);
    const c = k % 3;
    // U face (y = 3): row 0 at the back.
    polys.push({ i: k, pts: [project(c, r, 3), project(c + 1, r, 3), project(c + 1, r + 1, 3), project(c, r + 1, 3)] });
    // F face (v = 3): row 0 at the top.
    polys.push({
      i: 18 + k,
      pts: [project(c, 3, 3 - r), project(c + 1, 3, 3 - r), project(c + 1, 3, 2 - r), project(c, 3, 2 - r)],
    });
    // R face (u = 3): column 0 at the front.
    polys.push({
      i: 9 + k,
      pts: [project(3, 3 - c, 3 - r), project(3, 2 - c, 3 - r), project(3, 2 - c, 2 - r), project(3, 3 - c, 2 - r)],
    });
  }
  const pad = 0.15;
  const [minX, maxX, minY, maxY] = [-3 * COS - pad, 3 * COS + pad, -3 - pad, 3 + pad];
  return (
    <svg
      viewBox={`${minX} ${minY} ${maxX - minX} ${maxY - minY}`}
      width={size}
      height={size}
      aria-hidden="true"
      strokeLinejoin="round"
    >
      {polys.map(({ i, pts }) => (
        <polygon
          key={i}
          points={pts.map(([x, y]) => `${x},${y}`).join(' ')}
          style={{ fill: fill(i) }}
          stroke="var(--bg, #000)"
          strokeWidth={0.09}
        />
      ))}
    </svg>
  );
}
