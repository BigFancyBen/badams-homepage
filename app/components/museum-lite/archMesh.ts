import { BufferAttribute, BufferGeometry, type Matrix4 } from "three";

/**
 * A small mesh builder for architecture, a port of museum/scripts/arch_mesh.gd: bevelled boxes, 2D
 * profiles swept along a line or around a rectangle (mouldings), lathes, flutes, tubes and soft
 * quads, with real normals, metre-scaled UVs and a vertex colour that carries baked ambient
 * occlusion (`ao`, multiplied in as each vertex is added).
 *
 * Profiles are [x, y] lists: x out along the surface normal N, y along V (up the wall, or outward
 * around a ring). Walk the profile with the air on your right. Triangle winding is fixed from the
 * normals, so a profile or a basis with the wrong handedness never shows up as a missing face.
 */

export type V3 = readonly [number, number, number];
export type Profile = readonly (readonly [number, number])[];
export type Tint = readonly [number, number, number, number];

export const WHITE: Tint = [1, 1, 1, 1];
export const RIGHT: V3 = [1, 0, 0];
export const UP: V3 = [0, 1, 0];
export const DOWN: V3 = [0, -1, 0];
export const BACK: V3 = [0, 0, 1];
export const grey = (v: number): Tint => [v, v, v, 1];

const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const neg = (a: V3): V3 => [-a[0], -a[1], -a[2]];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: V3): number => Math.hypot(a[0], a[1], a[2]);
const norm = (a: V3): V3 => {
  const l = len(a);
  return l > 1e-12 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 1, 0];
};
/** a + b * kb + c * kc */
const comb = (a: V3, b: V3, kb: number, c: V3, kc: number): V3 => [a[0] + b[0] * kb + c[0] * kc, a[1] + b[1] * kb + c[1] * kc, a[2] + b[2] * kb + c[2] * kc];
export const v3 = { add, sub, mul, neg, dot, cross, len, norm, comb };

/** An arc of a profile: centre, radius, from a0 to a1 degrees in n steps. */
export function arc(cx: number, cy: number, r: number, a0: number, a1: number, n: number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180;
    out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return out;
}

/** Per edge of a profile, the normal at its start and end, smoothed across shallow corners. */
function edgeNormals(profile: Profile, smoothDeg: number): [number, number, number, number][] {
  const ne = profile.length - 1;
  const en: [number, number][] = [];
  for (let k = 0; k < ne; k++) {
    const ex = profile[k + 1][0] - profile[k][0];
    const ey = profile[k + 1][1] - profile[k][1];
    const l = Math.hypot(ex, ey);
    en.push(l > 1e-9 ? [ey / l, -ex / l] : [1, 0]);
  }
  const cs = Math.cos((smoothDeg * Math.PI) / 180);
  const mid = (a: [number, number], b: [number, number]): [number, number] => {
    const x = a[0] + b[0];
    const y = a[1] + b[1];
    const l = Math.hypot(x, y) || 1;
    return [x / l, y / l];
  };
  const out: [number, number, number, number][] = [];
  for (let k = 0; k < ne; k++) {
    let n0 = en[k];
    let n1 = en[k];
    if (k > 0 && en[k - 1][0] * en[k][0] + en[k - 1][1] * en[k][1] > cs) n0 = mid(en[k - 1], en[k]);
    if (k < ne - 1 && en[k + 1][0] * en[k][0] + en[k + 1][1] * en[k][1] > cs) n1 = mid(en[k + 1], en[k]);
    out.push([n0[0], n0[1], n1[0], n1[1]]);
  }
  return out;
}

/** Flute profile 0..1 (1 the deepest) for a position in flute units; a flat arris at the ends. */
function flute(x: number): number {
  const f = x - Math.floor(x);
  if (f < 0.12 || f > 0.88) return 0;
  const u = (f - 0.12) / 0.76;
  return Math.sqrt(Math.max(0, 1 - (2 * u - 1) ** 2));
}

export class ArchMesh {
  pos: number[] = [];
  nrm: number[] = [];
  uvs: number[] = [];
  col: number[] = [];
  idx: number[] = [];
  /** Multiplied into the colour of every vertex added: (world position, world normal) -> 0..1. */
  ao: ((p: V3, n: V3) => number) | null = null;
  /** Applied to everything that is added (positions and normals); a rotation and a translation only. */
  xf: Matrix4 | null = null;

  get empty(): boolean {
    return this.idx.length === 0;
  }
  get triangles(): number {
    return this.idx.length / 3;
  }

  vtx(p: V3, n: V3, u = 0, v = 0, c: Tint = WHITE): number {
    let wp = p;
    let wn = norm(n);
    if (this.xf) {
      const e = this.xf.elements;
      wp = [e[0] * p[0] + e[4] * p[1] + e[8] * p[2] + e[12], e[1] * p[0] + e[5] * p[1] + e[9] * p[2] + e[13], e[2] * p[0] + e[6] * p[1] + e[10] * p[2] + e[14]];
      wn = norm([e[0] * n[0] + e[4] * n[1] + e[8] * n[2], e[1] * n[0] + e[5] * n[1] + e[9] * n[2], e[2] * n[0] + e[6] * n[1] + e[10] * n[2]]);
    }
    const k = this.ao ? this.ao(wp, wn) : 1;
    this.pos.push(wp[0], wp[1], wp[2]);
    this.nrm.push(wn[0], wn[1], wn[2]);
    this.uvs.push(u, v);
    this.col.push(c[0] * k, c[1] * k, c[2] * k, c[3]);
    return this.pos.length / 3 - 1;
  }

  private at(i: number, from: number[]): V3 {
    return [from[i * 3], from[i * 3 + 1], from[i * 3 + 2]];
  }

  tri(a: number, b: number, c: number): void {
    const pa = this.at(a, this.pos);
    const g = cross(sub(this.at(c, this.pos), pa), sub(this.at(b, this.pos), pa));
    if (dot(g, g) < 1e-12) return;
    const ns = add(add(this.at(a, this.nrm), this.at(b, this.nrm)), this.at(c, this.nrm));
    /* three.js front faces wind counter-clockwise: the opposite of Godot's, so the test is flipped */
    if (dot(g, ns) >= 0) this.idx.push(a, c, b);
    else this.idx.push(a, b, c);
  }

  quad(a: number, b: number, c: number, d: number): void {
    this.tri(a, b, c);
    this.tri(a, c, d);
  }

  /** A flat quad from four corners (in order around it) with one normal. */
  flat(p0: V3, p1: V3, p2: V3, p3: V3, n: V3, c: Tint = WHITE): void {
    const u = len(sub(p1, p0));
    const v = len(sub(p3, p0));
    this.quad(this.vtx(p0, n, 0, 0, c), this.vtx(p1, n, u, 0, c), this.vtx(p2, n, u, v, c), this.vtx(p3, n, 0, v, c));
  }

  /** A rectangle centred at c spanned by half-vectors ha and hv, facing n. */
  plane(c: V3, ha: V3, hv: V3, n: V3, tint: Tint = WHITE): void {
    this.flat(comb(c, ha, -1, hv, -1), comb(c, ha, 1, hv, -1), comb(c, ha, 1, hv, 1), comb(c, ha, -1, hv, 1), n, tint);
  }

  /** Sweep a profile along the straight line a->b. N is the profile's x axis, V its y axis. */
  sweepLine(profile: Profile, a: V3, b: V3, N: V3, V: V3, tint: Tint = WHITE, smoothDeg = 35): void {
    const ens = edgeNormals(profile, smoothDeg);
    const lab = len(sub(b, a));
    let vlen = 0;
    for (let k = 0; k < profile.length - 1; k++) {
      const p0 = profile[k];
      const p1 = profile[k + 1];
      const seg = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      const n = ens[k];
      const w0 = comb([0, 0, 0], N, p0[0], V, p0[1]);
      const w1 = comb([0, 0, 0], N, p1[0], V, p1[1]);
      const n0 = comb([0, 0, 0], N, n[0], V, n[1]);
      const n1 = comb([0, 0, 0], N, n[2], V, n[3]);
      const i0 = this.vtx(add(a, w0), n0, 0, vlen, tint);
      const i1 = this.vtx(add(a, w1), n1, 0, vlen + seg, tint);
      const i2 = this.vtx(add(b, w1), n1, lab, vlen + seg, tint);
      const i3 = this.vtx(add(b, w0), n0, lab, vlen, tint);
      this.quad(i0, i1, i2, i3);
      vlen += seg;
    }
  }

  /**
   * Sweep a profile around a rectangle with mitred corners. The rectangle is centred at c and spans
   * +-hw along A and +-hh along V; the profile's y runs outward from its edge, x along N.
   * sides: bitmask 1 top (+V), 2 right (+A), 4 bottom (-V), 8 left (-A).
   */
  sweepRect(profile: Profile, c: V3, A: V3, V: V3, N: V3, hw: number, hh: number, tint: Tint = WHITE, sides = 15, smoothDeg = 35): void {
    const ens = edgeNormals(profile, smoothDeg);
    const defs: [number, V3, number, number, number, number][] = [
      [1, V, -1, 1, 1, 1],
      [2, A, 1, 1, 1, -1],
      [4, neg(V), 1, -1, -1, -1],
      [8, neg(A), -1, -1, -1, 1],
    ];
    const rc = (cx: number, cy: number, p: readonly [number, number]): V3 => add(comb(c, A, cx * (hw + p[1]), V, cy * (hh + p[1])), mul(N, p[0]));
    for (const [bit, o, ax, ay, bx, by] of defs) {
      if ((sides & bit) === 0) continue;
      let vlen = 0;
      const sideLen = bit === 1 || bit === 4 ? hw * 2 : hh * 2;
      for (let k = 0; k < profile.length - 1; k++) {
        const p0 = profile[k];
        const p1 = profile[k + 1];
        const seg = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
        const n = ens[k];
        const nw0 = comb([0, 0, 0], N, n[0], o, n[1]);
        const nw1 = comb([0, 0, 0], N, n[2], o, n[3]);
        const i0 = this.vtx(rc(ax, ay, p0), nw0, 0, vlen, tint);
        const i1 = this.vtx(rc(ax, ay, p1), nw1, 0, vlen + seg, tint);
        const i2 = this.vtx(rc(bx, by, p1), nw1, sideLen, vlen + seg, tint);
        const i3 = this.vtx(rc(bx, by, p0), nw0, sideLen, vlen, tint);
        this.quad(i0, i1, i2, i3);
        vlen += seg;
      }
    }
  }

  /** A box with chamfered edges (chamfer r) and flat faces. */
  bevelBox(centre: V3, size: V3, r: number, tint: Tint = WHITE): void {
    const hs = [size[0] / 2, size[1] / 2, size[2] / 2];
    r = Math.min(r, Math.min(hs[0], hs[1], hs[2]) * 0.9);
    const ax: V3[] = [RIGHT, UP, BACK];
    for (let a = 0; a < 3; a++) {
      const t1 = (a + 1) % 3;
      const t2 = (a + 2) % 3;
      for (const s of [-1, 1]) {
        const n = mul(ax[a], s);
        const c0 = add(centre, mul(n, hs[a]));
        const e1 = mul(ax[t1], hs[t1] - r);
        const e2 = mul(ax[t2], hs[t2] - r);
        this.quad(
          this.vtx(comb(c0, e1, -1, e2, -1), n, -hs[t1], -hs[t2], tint),
          this.vtx(comb(c0, e1, 1, e2, -1), n, hs[t1], -hs[t2], tint),
          this.vtx(comb(c0, e1, 1, e2, 1), n, hs[t1], hs[t2], tint),
          this.vtx(comb(c0, e1, -1, e2, 1), n, -hs[t1], hs[t2], tint),
        );
      }
    }
    for (let a1 = 0; a1 < 3; a1++) {
      for (let a2 = a1 + 1; a2 < 3; a2++) {
        const a3 = 3 - a1 - a2;
        for (const s1 of [-1, 1]) {
          for (const s2 of [-1, 1]) {
            const n = norm(comb([0, 0, 0], ax[a1], s1, ax[a2], s2));
            const ps: number[] = [];
            for (const s3 of [-1, 1]) {
              const base = add(centre, mul(ax[a3], s3 * (hs[a3] - r)));
              ps.push(this.vtx(comb(base, ax[a1], s1 * hs[a1], ax[a2], s2 * (hs[a2] - r)), n, s3 * hs[a3], 0, tint));
              ps.push(this.vtx(comb(base, ax[a1], s1 * (hs[a1] - r), ax[a2], s2 * hs[a2]), n, s3 * hs[a3], r, tint));
            }
            this.quad(ps[0], ps[1], ps[3], ps[2]);
          }
        }
      }
    }
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const n = norm([sx, sy, sz]);
          const [cx, cy, cz] = centre;
          this.tri(
            this.vtx([cx + sx * hs[0], cy + sy * (hs[1] - r), cz + sz * (hs[2] - r)], n, 0, 0, tint),
            this.vtx([cx + sx * (hs[0] - r), cy + sy * hs[1], cz + sz * (hs[2] - r)], n, r, 0, tint),
            this.vtx([cx + sx * (hs[0] - r), cy + sy * (hs[1] - r), cz + sz * hs[2]], n, 0, r, tint),
          );
        }
      }
    }
  }

  /** Revolve a profile (x the radius, y the height) round Y at `at`. Walk bottom to top on the outside. */
  lathe(profile: Profile, at: V3, segs = 24, tint: Tint = WHITE, smoothDeg = 40): void {
    const ens = edgeNormals(profile, smoothDeg);
    let vlen = 0;
    for (let k = 0; k < profile.length - 1; k++) {
      const p0 = profile[k];
      const p1 = profile[k + 1];
      const seg = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      const n = ens[k];
      let prev0 = -1;
      let prev1 = -1;
      for (let s = 0; s <= segs; s++) {
        const a = (Math.PI * 2 * s) / segs;
        const cx = Math.cos(a);
        const cz = Math.sin(a);
        const u = a * Math.max(p0[0], p1[0]);
        const i0 = this.vtx([at[0] + cx * p0[0], at[1] + p0[1], at[2] + cz * p0[0]], [cx * n[0], n[1], cz * n[0]], u, vlen, tint);
        const i1 = this.vtx([at[0] + cx * p1[0], at[1] + p1[1], at[2] + cz * p1[0]], [cx * n[2], n[3], cz * n[2]], u, vlen + seg, tint);
        if (prev0 >= 0) this.quad(prev0, prev1, i1, i0);
        prev0 = i0;
        prev1 = i1;
      }
      vlen += seg;
    }
  }

  /** A flat disc at `at` with radius r, facing n (up by default). */
  disc(at: V3, r: number, n: V3 = UP, segs = 24, tint: Tint = WHITE): void {
    const A: V3 = Math.abs(n[0]) < 0.9 ? RIGHT : UP;
    const t1 = norm(cross(n, A));
    const t2 = norm(cross(n, t1));
    const c = this.vtx(at, n, 0.5, 0.5, tint);
    let prev = -1;
    for (let s = 0; s <= segs; s++) {
      const a = (Math.PI * 2 * s) / segs;
      const i = this.vtx(comb(at, t1, Math.cos(a) * r, t2, Math.sin(a) * r), n, 0.5 + Math.cos(a) * 0.5, 0.5 + Math.sin(a) * 0.5, tint);
      if (prev >= 0) this.tri(c, prev, i);
      prev = i;
    }
  }

  /** A round tube along a polyline (parallel-transport frames), open ends. */
  tube(pts: V3[], radius: number, sides = 8, tint: Tint = WHITE): void {
    const n = pts.length;
    if (n < 2) return;
    const rings: number[][] = [];
    const t0 = norm(sub(pts[1], pts[0]));
    let side = norm(cross(t0, Math.abs(t0[1]) < 0.9 ? UP : RIGHT));
    let acc = 0;
    for (let i = 0; i < n; i++) {
      const t = norm(i === 0 ? sub(pts[1], pts[0]) : i === n - 1 ? sub(pts[i], pts[i - 1]) : sub(pts[i + 1], pts[i - 1]));
      side = norm(sub(side, mul(t, dot(side, t))));
      const up = norm(cross(t, side));
      if (i > 0) acc += len(sub(pts[i], pts[i - 1]));
      const ring: number[] = [];
      for (let s = 0; s <= sides; s++) {
        const a = (Math.PI * 2 * s) / sides;
        const d = comb([0, 0, 0], side, Math.cos(a), up, Math.sin(a));
        ring.push(this.vtx(add(pts[i], mul(d, radius)), d, acc, a * radius, tint));
      }
      rings.push(ring);
    }
    for (let i = 0; i < n - 1; i++) {
      for (let s = 0; s < sides; s++) this.quad(rings[i][s], rings[i + 1][s], rings[i + 1][s + 1], rings[i][s + 1]);
    }
  }

  /** A tapered fluted shaft, radius r0 at y0 up to r1 at y1, with `flutes` grooves of the given depth. */
  flutedShaft(at: V3, r0: number, r1: number, y0: number, y1: number, flutes: number, depth: number, perFlute = 6, rings = 3): void {
    const total = flutes * perFlute;
    const ids: number[][] = [];
    for (let rr = 0; rr <= rings; rr++) {
      const f = rr / rings;
      const y = y0 + (y1 - y0) * f;
      /* a hint of entasis */
      const r = r0 + (r1 - r0) * f + 0.012 * Math.sin(f * Math.PI);
      const ring: number[] = [];
      for (let s = 0; s <= total; s++) {
        const a = (Math.PI * 2 * s) / total;
        const fx = (s % total) / perFlute;
        const fl = flute(fx);
        const rad = r - depth * fl * (r / r0);
        const dfl = (flute(fx + 0.01) - fl) / 0.01;
        const drda = (-depth * (r / r0) * dfl * flutes) / (Math.PI * 2);
        const dir: V3 = [Math.cos(a), 0, Math.sin(a)];
        const tang: V3 = [-Math.sin(a), 0, Math.cos(a)];
        const shade = 1 - 0.55 * fl;
        ring.push(this.vtx([at[0] + dir[0] * rad, at[1] + y, at[2] + dir[2] * rad], comb([0, 0, 0], dir, rad, tang, -drda), a * r, y, grey(shade)));
      }
      ids.push(ring);
    }
    for (let rr = 0; rr < rings; rr++) {
      for (let s = 0; s < total; s++) this.quad(ids[rr][s], ids[rr + 1][s], ids[rr + 1][s + 1], ids[rr][s + 1]);
    }
  }

  toGeometry(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute("normal", new BufferAttribute(new Float32Array(this.nrm), 3));
    g.setAttribute("uv", new BufferAttribute(new Float32Array(this.uvs), 2));
    g.setAttribute("aColor", new BufferAttribute(new Float32Array(this.col), 4));
    const n = this.pos.length / 3;
    g.setIndex(new BufferAttribute(n > 65535 ? new Uint32Array(this.idx) : new Uint16Array(this.idx), 1));
    return g;
  }
}
