/**
 * WebGL drawing for CubeView (lazy-loaded together with three.js).
 * Meshes are built once; per update only the colour slots and the turning
 * layer's transforms change, and a frame is drawn on demand.
 */
import {
  AmbientLight,
  BoxGeometry,
  Matrix4,
  NeutralToneMapping,
  PMREMGenerator,
  CanvasTexture,
  CircleGeometry,
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  Material,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  Scene,
  SRGBColorSpace,
  TextureLoader,
  Vector3,
  WebGLRenderer,
  BufferGeometry,
  Float32BufferAttribute,
  type Texture,
} from 'three';
import type { Face } from '@cube/contracts';
import { faceOfNormal, faceletIndex, FACE_NORMAL, moveGeometry, outerFaces, turnsCubie, type Vec } from './geometry.js';
import { stateAt } from './state.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { CubeAppearance } from '../cube/appearance.js';
import { meshPiece, PIECE_HALF, pieceType, slotRotation, type PieceType } from './pieces.js';
import type { Orientation } from './pov.js';

/** Triangles drawn per frame by the last created scene (for diagnostics). */
export let triangles = 0;
export type Stateish = ReturnType<typeof stateAt>;
export interface View { yaw: number; pitch: number }

const FACES: Face[] = ['R', 'L', 'U', 'D', 'F', 'B']; // material index order (+x -x +y -y +z -z)
const DEFAULT_COLOURS: Record<Face, string> = {
  U: '#f6f6f4', R: '#ef2b1c', F: '#15b34f', D: '#f8d21a', L: '#ff7a12', B: '#1f4fd6',
};
const DEG = Math.PI / 180;

// Tile surface of the model, in cells from a piece's centre: tiles sit between TILE_IN and TILE_OUT.
const TILE_IN = 0.445;
const TILE_OUT = 0.481;
export const TILE_TOP_FOR_TESTS = TILE_OUT;
const CIRCLE_R = 0.43; // the model tile's flat top reaches ~0.432 at mid-side: the circle touches it
const CORNER_R = 0.575; // in-plane distance of the tile rim's corner (the furthest point)
const DENT = 0.03; // how far the four corners sit below the flat circle

/**
 * The model's stickers have big corner radii, so where four meet the near-black body shows as a
 * pointed star. Growing every sticker about its own centre by this factor (in its plane only)
 * narrows the seams and shrinks those stars without any two stickers touching.
 */
export const TILE_GROW = 1.03;

/** Scale a sticker tile in its own plane (normal axis `a`) about the middle of its footprint. */
export function growTile(geo: BufferGeometry, a: number, k = TILE_GROW): void {
  geo.computeBoundingBox();
  const box = geo.boundingBox!;
  const p = geo.getAttribute('position');
  for (const ax of [(a + 1) % 3, (a + 2) % 3]) {
    const mid = (box.min.getComponent(ax) + box.max.getComponent(ax)) / 2;
    for (let i = 0; i < p.count; i++) p.setComponent(i, ax, mid + (p.getComponent(i, ax) - mid) * k);
  }
  p.needsUpdate = true;
  geo.computeBoundingBox();
}

/** One smooth dip: zero (and flat) inside the circle, deepest at the diagonal corners. */
export function centreDent(r: number): number {
  const t = Math.min(1, Math.max(0, (r - CIRCLE_R) / (CORNER_R - CIRCLE_R)));
  return DENT * t * t * t * (t * (t * 6 - 15) + 10);
}

type P2 = [number, number];

/** Outline of one height level of the model tile, as points sorted by angle. */
function ringOf(model: BufferGeometry, a: number, s: number, level: 'top' | 'rim'): P2[] {
  const p = model.getAttribute('position');
  const b = (a + 1) % 3;
  const c = (a + 2) % 3;
  const pts: P2[] = [];
  for (let i = 0; i < p.count; i++) {
    const w = s * p.getComponent(i, a);
    if (level === 'top' ? w < TILE_OUT - 1e-3 : w > TILE_IN + 1e-3) continue;
    const q: P2 = [p.getComponent(i, b), p.getComponent(i, c)];
    if (!pts.some((o) => Math.hypot(o[0] - q[0], o[1] - q[1]) < 1e-4)) pts.push(q);
  }
  return pts.sort((u, v) => Math.atan2(u[1], u[0]) - Math.atan2(v[1], v[0]));
}

/** Distance from the origin to the closed polygon along angle th. */
function radiusAt(poly: P2[], th: number): number {
  const d: P2 = [Math.cos(th), Math.sin(th)];
  let best = 0;
  for (let i = 0; i < poly.length; i++) {
    const P = poly[i]!;
    const Q = poly[(i + 1) % poly.length]!;
    const e: P2 = [Q[0] - P[0], Q[1] - P[1]];
    const den = e[0] * d[1] - e[1] * d[0];
    if (Math.abs(den) < 1e-12) continue;
    const t = -(P[0] * d[1] - P[1] * d[0]) / den;
    if (t < -1e-9 || t > 1 + 1e-9) continue;
    best = Math.max(best, (P[0] + t * e[0]) * d[0] + (P[1] + t * e[1]) * d[1]);
  }
  return best;
}

/** Split every triangle into four, `levels` times (positions only, non-indexed). */
function subdivide(geo: BufferGeometry, levels: number): BufferGeometry {
  let pos = Array.from(geo.toNonIndexed().getAttribute('position').array);
  for (let l = 0; l < levels; l++) {
    const out: number[] = [];
    for (let i = 0; i < pos.length; i += 9) {
      const A = pos.slice(i, i + 3);
      const B = pos.slice(i + 3, i + 6);
      const C = pos.slice(i + 6, i + 9);
      const m = (P: number[], Q: number[]) => [(P[0]! + Q[0]!) / 2, (P[1]! + Q[1]!) / 2, (P[2]! + Q[2]!) / 2];
      const ab = m(A, B), bc = m(B, C), ca = m(C, A);
      out.push(...A, ...ab, ...ca, ...ab, ...B, ...bc, ...ca, ...bc, ...C, ...ab, ...bc, ...ca);
    }
    pos = out;
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  return g;
}

const BODY_FADE = 0.25; // the dark body follows the dip over its top 0.25 cells

/** Dark body of a centre piece, with its top lowered by the same dip as the tile above it. */
export function centreBodyGeometry(model: BufferGeometry, face: Face): BufferGeometry {
  const n = FACE_NORMAL[face];
  const a = n[0] ? 0 : n[1] ? 1 : 2;
  const s = n[a]! > 0 ? 1 : -1;
  const b = (a + 1) % 3;
  const c = (a + 2) % 3;
  const g = mergeVertices(subdivide(model, 3), 1e-4);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const w = s * p.getComponent(i, a);
    const f = Math.min(1, Math.max(0, 1 - (TILE_IN - w) / BODY_FADE));
    const wt = f * f * (3 - 2 * f);
    if (wt <= 0) continue;
    p.setComponent(i, a, p.getComponent(i, a) - s * centreDent(Math.hypot(p.getComponent(i, b), p.getComponent(i, c))) * wt);
  }
  g.computeVertexNormals();
  return g;
}

/**
 * Centre tile: the model tile's footprint and rounded edge, rebuilt as a regular polar mesh so
 * the circle is perfectly flat. Outside the circle the whole surface (top and edge) sinks along
 * one smooth dip that is deepest at the four corners. From above it reads as one smooth square.
 */
export function centreTileGeometry(model: BufferGeometry, face: Face): BufferGeometry {
  const n = FACE_NORMAL[face];
  const a = n[0] ? 0 : n[1] ? 1 : 2;
  const s = n[a]! > 0 ? 1 : -1;
  const b = (a + 1) % 3;
  const c = (a + 2) % 3;
  const top = ringOf(model, a, s, 'top');
  const rim = ringOf(model, a, s, 'rim');
  const N = 160; // around
  const J = 48; // rings across the flat top
  const B = 8; // rows down the rounded edge
  const pos: number[] = [];
  const put = (x: number, y: number, w: number): void => {
    const q = [0, 0, 0];
    q[a] = s * (w - centreDent(Math.hypot(x, y)));
    q[b] = x;
    q[c] = y;
    pos.push(q[0]!, q[1]!, q[2]!);
  };
  put(0, 0, TILE_OUT);
  const tr: number[] = [];
  const rr: number[] = [];
  for (let k = 0; k < N; k++) {
    const th = (k / N) * Math.PI * 2 - Math.PI;
    tr.push(radiusAt(top, th));
    rr.push(radiusAt(rim, th));
  }
  for (let j = 1; j <= J; j++) {
    for (let k = 0; k < N; k++) {
      const th = (k / N) * Math.PI * 2 - Math.PI;
      const r = (j / J) * tr[k]!;
      put(r * Math.cos(th), r * Math.sin(th), TILE_OUT);
    }
  }
  for (let i = 1; i <= B; i++) {
    const t = (i / B) * (Math.PI / 2);
    for (let k = 0; k < N; k++) {
      const th = (k / N) * Math.PI * 2 - Math.PI;
      const r = tr[k]! + (rr[k]! - tr[k]!) * Math.sin(t);
      put(r * Math.cos(th), r * Math.sin(th), TILE_OUT - (TILE_OUT - TILE_IN) * (1 - Math.cos(t)));
    }
  }
  const ring = (j: number, k: number): number => 1 + (j - 1) * N + (k % N);
  const idx: number[] = [];
  for (let k = 0; k < N; k++) idx.push(0, ring(1, k), ring(1, k + 1));
  for (let j = 1; j < J + B; j++) {
    for (let k = 0; k < N; k++) {
      idx.push(ring(j, k), ring(j + 1, k), ring(j, k + 1), ring(j, k + 1), ring(j + 1, k), ring(j + 1, k + 1));
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  // winding: the first triangle must face along the face normal
  const A = new Vector3().fromArray(pos, 0);
  const Bv = new Vector3().fromArray(pos, 3 * ring(1, 0));
  const Cv = new Vector3().fromArray(pos, 3 * ring(1, 1));
  if (Bv.sub(A).cross(Cv.sub(A)).dot(new Vector3(n[0], n[1], n[2])) < 0) {
    for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2]!, idx[i + 1]!];
    g.setIndex(idx);
  }
  g.computeVertexNormals();
  return g;
}

/** Radius of a sphere that holds the whole cube in any orientation, plus a small margin. */
export const FIT_RADIUS = 2.75;

/** Half the cube's edge, outer faces of the pieces. */
const CUBE_HALF = 1.5;

/**
 * Camera distance at which a sphere of `radius` at the origin just fits a view of vertical
 * field of view `fovDeg` and width/height `aspect`: the narrower of the two angles decides.
 */
export function fitDistance(aspect: number, fovDeg: number, radius = FIT_RADIUS): number {
  const half = (fovDeg * Math.PI) / 360;
  const limit = Math.atan(Math.tan(half) * Math.min(1, Math.max(0.01, aspect)));
  return radius / Math.sin(limit);
}

/** Share of the view height the picture is moved up so the silhouette looks centred. */
export const FRAME_LIFT = 0.04;

export interface CubeScene {
  setRotation(q: Orientation): void;
  setView(v: View): void;
  update(st: Stateish): void;
  /** Recolour live (palette and body); the model cannot change, recreate the scene for that. */
  setAppearance(a: CubeAppearance): void;
  requestRender(): void;
  resize(): void;
  dispose(): void;
}

function shadowTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(0,0,0,0.7)');
  grad.addColorStop(0.5, 'rgba(0,0,0,0.3)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return new CanvasTexture(c);
}

export function createCubeScene(root: HTMLElement, onLost: () => void, appearance?: CubeAppearance): CubeScene {
  const css = getComputedStyle(root);
  const colours = {} as Record<Face, string>;
  for (const f of FACES) colours[f] = css.getPropertyValue(`--c3-${f}`).trim() || DEFAULT_COLOURS[f];
  let bodyCss = css.getPropertyValue('--c3-body').trim() || '#121317';
  if (appearance) {
    for (const f of FACES) colours[f] = appearance.palette[f];
    bodyCss = appearance.body;
  }
  const logoMatch = /url\((['"]?)(.*?)\1\)/.exec(css.getPropertyValue('--c3-logo'));
  const logoUrl = logoMatch?.[2] ?? '';

  const renderer = new WebGLRenderer({ antialias: true, alpha: true });
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.domElement.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block';
  root.appendChild(renderer.domElement);

  const scene = new Scene();
  const camera = new PerspectiveCamera(28, 1, 3, 60);
  const key = new DirectionalLight(0xffffff, 0.7);
  key.position.set(3.5, 6, 5);
  const fill = new DirectionalLight(0xdbe6ff, 0.3);
  fill.position.set(-5, 1.5, 3);
  scene.add(key, fill, new HemisphereLight(0xffffff, 0x3a3d48, 0.2), new AmbientLight(0xffffff, 0.04));

  const disposables: { dispose(): void }[] = [renderer];
  const own = <T extends { dispose(): void }>(x: T): T => (disposables.push(x), x);

  // soft procedural studio reflections
  const pmrem = own(new PMREMGenerator(renderer));
  const room = new RoomEnvironment();
  const envRT = own(pmrem.fromScene(room, 0.04));
  scene.environment = envRT.texture;
  room.traverse((o) => {
    const m = o as Mesh;
    m.geometry?.dispose();
    (m.material as Material | undefined)?.dispose();
  });

  const plastic: Record<string, MeshPhysicalMaterial> = {};
  for (const f of FACES) {
    plastic[f] = own(new MeshPhysicalMaterial({
      color: new Color(colours[f]), roughness: 0.4, metalness: 0, clearcoat: 0.12, clearcoatRoughness: 0.3, envMapIntensity: 0.3,
    }));
  }
  const dark = own(new MeshPhysicalMaterial({ color: new Color(bodyCss), roughness: 0.55, metalness: 0, envMapIntensity: 0.4 }));

  const cube = new Group();
  scene.add(cube);
  // dark mechanism visible through the junctions between pieces
  const core = new Mesh(own(new BoxGeometry(1.98, 1.98, 1.98)), dark);
  cube.add(core);

  const shadowTex = own(shadowTexture());
  const shadow = new Mesh(
    own(new PlaneGeometry(1, 1)),
    own(new MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false })),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = -1.95;
  shadow.scale.set(5, 5, 1);
  scene.add(shadow);

  let logoTex: Texture | null = null;
  const logoGeo = own(new CircleGeometry(0.22, 40));

  triangles = 0;
  interface Piece {
    pos: Vec;
    node: Group;
    mats: Material[];
    colours: string[];
    letters: (Face | null)[];
    parts?: { mesh: Mesh; face: Face; colour: string }[];
  }
  const pieces: Piece[] = [];
  function buildProcedural(): void {
  const types: PieceType[] = ['corner', 'edge', 'centre'];
  const geos = {} as Record<PieceType, BufferGeometry>;
  for (const ty of types) {
    geos[ty] = own(meshPiece(ty));
  }

  const Y = new Vector3(0, 1, 0);
  const mx = new Matrix4();
  for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) {
    if (!x && !y && !z) continue;
    const pos: Vec = [x, y, z];
    const ty = pieceType(pos);
    const m = slotRotation(pos);
    const mats: Material[] = [dark, dark, dark, dark, dark, dark];
    const mesh = new Mesh(geos[ty], mats);
    mx.set(m[0]!, m[1]!, m[2]!, 0, m[3]!, m[4]!, m[5]!, 0, m[6]!, m[7]!, m[8]!, 0, 0, 0, 0, 1);
    mesh.quaternion.setFromRotationMatrix(mx);
    const node = new Group();
    node.position.set(x, y, z);
    node.add(mesh);
    cube.add(node);
    const outer = outerFaces(pos);
    const letters = [0, 1, 2, 3, 4, 5].map((i) => {
      const a = i >> 1;
      const s = i & 1 ? -1 : 1;
      const w: Vec = [m[a]! * s + 0, m[3 + a]! * s + 0, m[6 + a]! * s + 0];
      const face = faceOfNormal(w);
      return outer.includes(face) ? face : null;
    });
    const piece: Piece = { pos, node, mats, colours: ['', '', '', '', '', ''], letters };
    triangles += ((geos[ty].index?.count ?? 0) / 3);
    if (outer.length === 1) {
      const face = outer[0]!;
      const n = FACE_NORMAL[face];
      const g = new Group();
      g.position.set(n[0] * PIECE_HALF, n[1] * PIECE_HALF, n[2] * PIECE_HALF);
      g.quaternion.setFromUnitVectors(Y, new Vector3(n[0], n[1], n[2]));
      if (face === 'U' && logoUrl) {
        const tex = new TextureLoader().load(logoUrl, () => api.requestRender());
        tex.colorSpace = SRGBColorSpace;
        logoTex = tex;
        const logo = new Mesh(logoGeo, new MeshBasicMaterial({ map: tex, transparent: true }));
        disposables.push(logo.material as MeshBasicMaterial);
        logo.rotation.x = -Math.PI / 2;
        logo.position.y = 0.002; // flat on the sticker, no raised cap
        g.add(logo);
      }
      node.add(g);
    }
    pieces.push(piece);
  }
  }

  let last: Stateish | null = null;
  let raf = 0;
  let disposed = false;

  function updateShadow(): void {
    // keep the shadow just under the cube's lowest corner, so a tilted cube never dips into it
    cube.updateMatrixWorld();
    const e = cube.matrixWorld.elements;
    shadow.position.y = -CUBE_HALF * (Math.abs(e[1]) + Math.abs(e[5]) + Math.abs(e[9])) - 0.06;
  }
  function resize(): void {
    const w = Math.max(1, root.clientWidth);
    const h = Math.max(1, root.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // centred on the cube (the camera looks straight at the origin) and fitted by the narrower side
    const d = fitDistance(w / h, camera.fov);
    // the default view looks down on the cube, so its silhouette (and shadow) sits a touch low: lift it
    camera.position.set(0, -FRAME_LIFT * 2 * d * Math.tan((camera.fov / 2) * DEG), d);
    camera.updateProjectionMatrix();
    requestRender();
  }
  function draw(): void {
    raf = 0;
    if (disposed) return;
    renderer.render(scene, camera);
  }
  function requestRender(): void {
    if (!raf && !disposed) raf = requestAnimationFrame(draw);
  }

  const q = new Quaternion();
  const v = new Vector3();
  function update(st: Stateish): void {
    last = st;
    const geo = st.turning ? moveGeometry(st.turning.move) : null;
    const deg = geo && st.turning ? geo.angle * st.turning.progress : 0;
    if (geo) {
      const a = new Vector3(0, 0, 0);
      a.setComponent(geo.axis, 1);
      q.setFromAxisAngle(a, deg * DEG);
    }
    for (const p of pieces) {
      for (let i = 0; i < 6; i++) {
        const letter = p.letters[i];
        if (!letter) continue;
        const c = st.facelets[faceletIndex(p.pos, letter)]!;
        if (c !== p.colours[i]) {
          p.colours[i] = c;
          p.mats[i] = plastic[c]!;
        }
      }
      if (p.parts) {
        for (const part of p.parts) {
          const c = st.facelets[faceletIndex(p.pos, part.face)]!;
          if (c !== part.colour) {
            part.colour = c;
            part.mesh.material = plastic[c]!;
          }
        }
      }
      if (geo && turnsCubie(geo, p.pos)) {
        v.set(p.pos[0], p.pos[1], p.pos[2]).applyQuaternion(q);
        p.node.position.copy(v);
        p.node.quaternion.copy(q);
      } else {
        p.node.position.set(p.pos[0], p.pos[1], p.pos[2]);
        p.node.quaternion.identity();
      }
    }
    requestRender();
  }

  const canvas = renderer.domElement;
  const lost = (e: Event) => { e.preventDefault(); onLost(); };
  const restored = () => { if (last) update(last); requestRender(); };
  canvas.addEventListener('webglcontextlost', lost);
  canvas.addEventListener('webglcontextrestored', restored);
  const ro = new ResizeObserver(resize);
  ro.observe(root);

  function setAppearance(a: CubeAppearance): void {
    // Materials are shared per colour letter and the piece caches hold letters, so recolouring the
    // materials in place repaints every sticker, including the GLB pieces, with no cache to clear.
    for (const f of FACES) {
      plastic[f]!.color.set(a.palette[f]);
    }
    dark.color.set(a.body);
    requestRender();
  }

  const api: CubeScene = {
    setAppearance,
    setView(nv) { cube.rotation.set(-nv.pitch * DEG, nv.yaw * DEG, 0); updateShadow(); requestRender(); },
    setRotation(q) { cube.quaternion.fromArray(q); updateShadow(); requestRender(); },
    update,
    requestRender,
    resize,
    dispose() {
      disposed = true;
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
      canvas.removeEventListener('webglcontextlost', lost);
      canvas.removeEventListener('webglcontextrestored', restored);
      logoTex?.dispose();
      for (const d of disposables) d.dispose();
      canvas.remove();
    },
  };
  api.setView({ yaw: -34, pitch: -26 });
  resize();
  buildProcedural();
  requestRender();
  return api;
}
