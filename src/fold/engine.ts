// Pure 2D fold geometry, no three.js, so it can be tested in Node.
//
// The paper is a set of flat faces. Each face remembers its polygon in
// original sheet coordinates (for UVs) and a 2D affine transform that places
// it in the current flat-folded state. A fold reflects every face on one side
// of a crease line across that line, and stacks those faces on top (valley)
// or underneath (mountain).

export type Vec2 = [number, number];

// Affine transform [a, b, c, d, e, f]: x' = a*x + c*y + e, y' = b*x + d*y + f
export type Affine = [number, number, number, number, number, number];

export interface Face {
  orig: Vec2[];
  aff: Affine;
  layer: number;
}

export interface FoldStep {
  /** Point on the paper that gets moved (the corner you grab). */
  from: Vec2;
  /** Where that point lands. The crease is the perpendicular bisector. */
  to: Vec2;
  /** valley folds toward the player, mountain folds away. */
  type?: "valley" | "mountain";
  /** Plain-language instruction for "Fold it for real". */
  text: string;
}

export interface Crease {
  /** A point on the crease line. */
  origin: Vec2;
  /** Unit direction along the crease. */
  dir: Vec2;
  /** Unit in-plane normal pointing toward the moving side. */
  normal: Vec2;
}

const EPS = 1e-7;
const IDENTITY: Affine = [1, 0, 0, 1, 0, 0];

export function applyAff(m: Affine, p: Vec2): Vec2 {
  return [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]];
}

/** Returns a ∘ b (apply b first, then a). */
export function composeAff(a: Affine, b: Affine): Affine {
  return [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
  ];
}

export function creaseFor(step: FoldStep): Crease {
  const [fx, fy] = step.from;
  const [tx, ty] = step.to;
  const dx = fx - tx;
  const dy = fy - ty;
  const len = Math.hypot(dx, dy);
  const normal: Vec2 = [dx / len, dy / len];
  return {
    origin: [(fx + tx) / 2, (fy + ty) / 2],
    dir: [-normal[1], normal[0]],
    normal,
  };
}

/** Signed distance from the crease, positive on the moving side. */
export function sideOf(c: Crease, p: Vec2): number {
  return (p[0] - c.origin[0]) * c.normal[0] + (p[1] - c.origin[1]) * c.normal[1];
}

function reflectAff(c: Crease): Affine {
  // Reflection across the line through origin with unit normal n:
  // p' = p - 2 (p·n - o·n) n
  const [nx, ny] = c.normal;
  const k = c.origin[0] * nx + c.origin[1] * ny;
  return [1 - 2 * nx * nx, -2 * nx * ny, -2 * nx * ny, 1 - 2 * ny * ny, 2 * k * nx, 2 * k * ny];
}

export function currentPolygon(face: Face): Vec2[] {
  return face.orig.map((p) => applyAff(face.aff, p));
}

function area(poly: Vec2[]): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}

/** Clip a face to one side of the crease (keep > 0 if keepPositive). */
function clipFace(face: Face, c: Crease, keepPositive: boolean): Face | null {
  const cur = currentPolygon(face);
  const sign = keepPositive ? 1 : -1;
  const d = cur.map((p) => sideOf(c, p) * sign);
  const orig: Vec2[] = [];
  for (let i = 0; i < cur.length; i++) {
    const j = (i + 1) % cur.length;
    const di = d[i];
    const dj = d[j];
    if (di >= -EPS) orig.push(face.orig[i]);
    if ((di > EPS && dj < -EPS) || (di < -EPS && dj > EPS)) {
      const t = di / (di - dj);
      const a = face.orig[i];
      const b = face.orig[j];
      orig.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  if (orig.length < 3) return null;
  const clipped: Face = { orig, aff: face.aff, layer: face.layer };
  if (Math.abs(area(currentPolygon(clipped))) < 1e-9) return null;
  return clipped;
}

export interface SplitResult {
  fixed: Face[];
  moving: Face[];
}

export function split(faces: Face[], c: Crease): SplitResult {
  const fixed: Face[] = [];
  const moving: Face[] = [];
  for (const f of faces) {
    const m = clipFace(f, c, true);
    const s = clipFace(f, c, false);
    if (m) moving.push(m);
    if (s) fixed.push(s);
  }
  return { fixed, moving };
}

/** Bake a completed 180° fold into a new flat state. */
export function applyFold(faces: Face[], step: FoldStep): Face[] {
  const c = creaseFor(step);
  const { fixed, moving } = split(faces, c);
  if (moving.length === 0) return faces;
  const r = reflectAff(c);
  const valley = (step.type ?? "valley") === "valley";
  const all = [...fixed, ...moving];
  const maxAll = Math.max(...all.map((f) => f.layer));
  const minAll = Math.min(...all.map((f) => f.layer));
  const maxMov = Math.max(...moving.map((f) => f.layer));
  const minMov = Math.min(...moving.map((f) => f.layer));
  const folded = moving.map((f) => ({
    orig: f.orig,
    aff: composeAff(r, f.aff),
    // Flipping a stack over reverses its order.
    layer: valley ? maxAll + 1 + (maxMov - f.layer) : minAll - 1 - (f.layer - minMov),
  }));
  return normalizeLayers([...fixed, ...folded]);
}

function normalizeLayers(faces: Face[]): Face[] {
  const layers = [...new Set(faces.map((f) => f.layer))].sort((a, b) => a - b);
  const rank = new Map(layers.map((l, i) => [l, i]));
  return faces.map((f) => ({ ...f, layer: rank.get(f.layer)! }));
}

/** The paper starts as a diamond (a square turned 45°), side length 1. */
export function initialFaces(): Face[] {
  const a = Math.SQRT1_2;
  return [{ orig: [[0, a], [-a, 0], [0, -a], [a, 0]], aff: IDENTITY, layer: 0 }];
}

export function foldAll(steps: FoldStep[], upTo = steps.length): Face[] {
  let faces = initialFaces();
  for (let i = 0; i < upTo; i++) faces = applyFold(faces, steps[i]);
  return faces;
}

/** True when the face shows its back (it has been flipped an odd number of times). */
export function isFlipped(face: Face): boolean {
  const m = face.aff;
  return m[0] * m[3] - m[1] * m[2] < 0;
}

/** Bounding box of the current flat state. */
export function bounds(faces: Face[]): { min: Vec2; max: Vec2 } {
  const min: Vec2 = [Infinity, Infinity];
  const max: Vec2 = [-Infinity, -Infinity];
  for (const f of faces) {
    for (const p of currentPolygon(f)) {
      min[0] = Math.min(min[0], p[0]);
      min[1] = Math.min(min[1], p[1]);
      max[0] = Math.max(max[0], p[0]);
      max[1] = Math.max(max[1], p[1]);
    }
  }
  return { min, max };
}
