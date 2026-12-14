import { InstancedMesh, Matrix4, Mesh, PlaneGeometry, ShaderMaterial, Vector4, type BufferGeometry, type IUniform, type Scene, type Texture } from "three";
import { arc, ArchMesh, BACK, DOWN, grey, RIGHT, UP, v3, WHITE, type Profile, type Tint, type V3 } from "./archMesh";
import { ART_CY, HALF_W, HALL_Z0, HALL_Z1, MQ_Z, PIC_X, PLAQUE_LEAN, PLAQUE_X, PLAQUE_Y, ST_Z0, ST_Z1, TRUSS_Y, WALL_H, type Plan } from "./hallPlan";
import type { Materials, MatName } from "./materials";
import { artShader } from "./shaders";
import { SURFACES, type Solids } from "./solids";

/**
 * The hall's static shell and what hangs in it, a port of museum/scripts/architecture.gd and
 * exhibits_build.gd: the floor, walls and coffered ceiling, the fluted columns and pilasters, the
 * skirting, wainscot, dado, picture rail and cornice, the portal's architrave, and per exhibit its
 * pictures in moulded frames with mat boards, its plinth and plaque stand, and the brass
 * stanchions with their velvet rope. Everything of one material is merged into one mesh in world
 * space, with ambient occlusion baked into the vertex colours, and soft contact shadows are
 * multiplied over the result.
 */

const CEIL_Y = WALL_H + 0.22;
const WALL_FACE = 7;
const COL_X = 6.5;
/** Mat board border around a picture. */
const MAT_B = 0.09;
const DADO_Y = 1.12;
const PANEL_Y0 = 1.6;
const PANEL_Y1 = 5.5;
const RAIL_Y = 5.8;
const SHADOW: readonly [number, number, number] = [0.05, 0.03, 0.035];

/* ---- moulding profiles: x out of the wall, y up (or outward around a rectangle) */
const PROF_SKIRTING: Profile = [[0, 0], [0.05, 0], [0.05, 0.3], [0.058, 0.32], [0.058, 0.345], [0.042, 0.37], [0.02, 0.4], [0, 0.41]];
const PROF_DADO: Profile = [[0, 0], [0.03, 0], [0.05, 0.02], [0.066, 0.05], [0.07, 0.08], [0.066, 0.11], [0.05, 0.14], [0.03, 0.156], [0, 0.16]];
const PROF_RAIL: Profile = [[0, 0], [0.03, 0], [0.03, 0.03], [0.05, 0.045], [0.056, 0.07], [0.05, 0.095], [0.03, 0.11], [0, 0.11]];
const PROF_PANEL: Profile = [[0, 0], [0.012, 0], [0.02, 0.01], [0.022, 0.022], [0.014, 0.032], [0.014, 0.042], [0.026, 0.052], [0.028, 0.064], [0.02, 0.074], [0, 0.074]];
const PROF_BEAD: Profile = [[0, 0], [0.01, 0], [0.016, 0.006], [0.016, 0.014], [0.01, 0.02], [0, 0.02]];
const PROF_CORNICE: Profile = [
  [0, 0], [0.07, 0], [0.07, 0.12], [0.1, 0.145], [0.1, 0.19], [0.13, 0.215], [0.13, 0.25],
  ...arc(0.62, 0.25, 0.49, 180, 90, 8),
  [0.64, 0.75], [0.64, 0.82], [0.61, 0.88], [0.55, 0.94], [0.5, 1], [0.5, 1.17], [0, 1.17],
];
const PROF_ARCHITRAVE: Profile = [[0, 0], [0.05, 0], [0.05, 0.02], [0.065, 0.03], [0.065, 0.14], [0.085, 0.16], [0.085, 0.2], [0.07, 0.215], [0.07, 0.3], [0.1, 0.32], [0.1, 0.36], [0, 0.36]];
const PROF_FRAME_INNER: Profile = [[0.095, 0], [0.14, 0], [0.15, 0.01], [0.15, 0.028], [0.128, 0.036], [0.122, 0.06]];
const PROF_FRAME_OUTER: Profile = [[0.122, 0.06], [0.14, 0.075], [0.162, 0.095], [0.168, 0.12], [0.16, 0.145], [0.14, 0.165], [0.15, 0.172], [0.15, 0.188], [0.135, 0.2], [0, 0.2]];
const PROF_PLINTH_FOOT: Profile = [[0.1, 0], [0.085, 0.02], [0.06, 0.035], [0.05, 0.06], [0, 0.06]];
const PROF_PLINTH_CAP: Profile = [[0.09, 0], [0.09, 0.07], [0.055, 0.07], [0.04, 0.06], [0.03, 0.04], [0, 0.025], [0, 0]];
/** A small raised-panel fillet on a field of the given depth. */
const beadOff = (d: number): Profile => [[d, 0], [d + 0.02, 0], [d + 0.026, 0.012], [d + 0.026, 0.026], [d, 0.036]];

/** Vertex occlusion for world-space architecture: dark where a surface meets the floor, the ceiling or a wall. */
export function archAo(p: V3): number {
  let k = 1;
  k *= 1 - 0.55 * Math.exp(-Math.max(p[1], 0) / 0.28);
  k *= 1 - 0.5 * Math.exp(-Math.max(CEIL_Y - p[1], 0) / 0.35);
  k *= 1 - 0.3 * Math.exp(-Math.max(WALL_FACE - Math.abs(p[0]), 0) / 0.18);
  return Math.min(Math.max(k, 0.2), 1);
}

/** A whole fluted column, 9.22 m, origin at its foot. */
function columnGeometry(): BufferGeometry {
  const b = new ArchMesh();
  const top = CEIL_Y;
  b.bevelBox([0, 0.17, 0], [1, 0.34, 1], 0.03);
  b.lathe([...arc(0.37, 0.41, 0.07, -90, 90, 4), [0.34, 0.48], [0.34, 0.53]], [0, 0, 0], 20, grey(0.85));
  const y1 = top - 1.12;
  b.flutedShaft([0, 0, 0], 0.34, 0.29, 0.52, y1, 12, 0.036, 6, 3);
  b.lathe(
    [[0.3, y1], [0.33, y1 + 0.02], ...arc(0.325, y1 + 0.06, 0.035, -90, 90, 4), [0.3, y1 + 0.1], [0.3, y1 + 0.12], [0.33, y1 + 0.2], [0.385, y1 + 0.32], [0.43, y1 + 0.43], [0.45, y1 + 0.52], [0.45, y1 + 0.6]],
    [0, 0, 0],
    20,
  );
  const abH = top - (y1 + 0.6);
  b.bevelBox([0, y1 + 0.6 + abH / 2, 0], [1, abH, 1], 0.035);
  return b.toGeometry();
}

/** A turned brass post, 0.94 m, origin at its foot. */
function stanchionGeometry(): BufferGeometry {
  const b = new ArchMesh();
  b.lathe(
    [
      [0.17, 0], [0.174, 0.014], [0.14, 0.04], [0.08, 0.06], [0.026, 0.074], [0.022, 0.1], [0.034, 0.118], [0.022, 0.14], [0.02, 0.36], [0.03, 0.378], [0.02, 0.4],
      [0.018, 0.7], [0.032, 0.72], [0.032, 0.74], [0.018, 0.76], [0.018, 0.82],
      ...arc(0, 0.88, 0.048, -128, 90, 6),
    ],
    [0, 0, 0],
    10,
  );
  return b.toGeometry();
}

/** The merged meshes being built, by material, and the contact shadows. */
class Arch {
  private merged = new Map<MatName, ArchMesh>();
  /** The plain shell (floor aside): wall faces with no baked occlusion. */
  readonly shell = new ArchMesh();
  readonly contact = new ArchMesh();
  readonly columns: V3[] = [];
  readonly stanchions: V3[] = [];

  mb(name: MatName): ArchMesh {
    let m = this.merged.get(name);
    if (!m) {
      m = new ArchMesh();
      m.ao = archAo;
      this.merged.set(name, m);
    }
    return m;
  }

  private shade(a: number): Tint {
    return [SHADOW[0], SHADOW[1], SHADOW[2], a];
  }

  /** A soft rectangular shadow: full strength inside +-hw x +-hh (along A and V), fading out over `margin`. */
  contactRect(c: V3, A: V3, V: V3, n: V3, hw: number, hh: number, margin: number, strength: number): void {
    const m = this.contact;
    const xs = [-hw - margin, -hw, hw, hw + margin];
    const ys = [-hh - margin, -hh, hh, hh + margin];
    const ids: number[] = [];
    for (let j = 0; j < 4; j++) {
      for (let i = 0; i < 4; i++) {
        const edge = i === 0 || i === 3 || j === 0 || j === 3;
        ids.push(m.vtx(v3.comb(c, A, xs[i], V, ys[j]), n, 0, 0, this.shade(edge ? 0 : strength)));
      }
    }
    for (let j = 0; j < 3; j++) {
      for (let i = 0; i < 3; i++) m.quad(ids[j * 4 + i], ids[j * 4 + i + 1], ids[(j + 1) * 4 + i + 1], ids[(j + 1) * 4 + i]);
    }
  }

  /** A soft round shadow on the floor: full strength to rIn, nothing at rOut. */
  contactDisc(c: V3, rIn: number, rOut: number, strength: number): void {
    const m = this.contact;
    const segs = 16;
    const ci = m.vtx(c, UP, 0, 0, this.shade(strength));
    const inner: number[] = [];
    const outer: number[] = [];
    for (let s = 0; s < segs; s++) {
      const a = (Math.PI * 2 * s) / segs;
      const d: V3 = [Math.cos(a), 0, Math.sin(a)];
      inner.push(m.vtx(v3.add(c, v3.mul(d, rIn)), UP, 0, 0, this.shade(strength)));
      outer.push(m.vtx(v3.add(c, v3.mul(d, rOut)), UP, 0, 0, this.shade(0)));
    }
    for (let s = 0; s < segs; s++) {
      const s2 = (s + 1) % segs;
      m.tri(ci, inner[s], inner[s2]);
      m.quad(inner[s], outer[s], outer[s2], inner[s2]);
    }
  }

  /** A one-sided gradient strip: full strength along the edge a->b, fading to nothing `w` away along dir. */
  contactStrip(a: V3, b: V3, dir: V3, w: number, strength: number, n: V3): void {
    const m = this.contact;
    m.quad(m.vtx(a, n, 0, 0, this.shade(strength)), m.vtx(b, n, 0, 0, this.shade(strength)), m.vtx(v3.add(b, v3.mul(dir, w)), n, 0, 0, this.shade(0)), m.vtx(v3.add(a, v3.mul(dir, w)), n, 0, 0, this.shade(0)));
  }

  /** Turn everything queued into scene nodes. Returns the triangle count. */
  flush(scene: Scene, mats: Materials): number {
    let tris = 0;
    const put = (m: ArchMesh, mat: ShaderMaterial, order = 0) => {
      if (m.empty) return;
      const mesh = new Mesh(m.toGeometry(), mat);
      mesh.frustumCulled = false;
      mesh.renderOrder = order;
      scene.add(mesh);
      tris += m.triangles;
    };
    put(this.shell, mats.get("wall"));
    for (const [name, m] of this.merged) put(m, mats.get(name));
    /* after the lights (the additive beams and pools draw at orders 10 to 12), as the Godot scene's priority 8 */
    put(this.contact, mats.contact(), 13);
    const xf = new Matrix4();
    const instanced = (geo: BufferGeometry, mat: ShaderMaterial, at: V3[]) => {
      if (!at.length) return;
      const im = new InstancedMesh(geo, mat, at.length);
      at.forEach((p, i) => im.setMatrixAt(i, xf.makeTranslation(p[0], p[1], p[2])));
      im.frustumCulled = false;
      scene.add(im);
      tris += ((geo.getIndex()?.count ?? 0) / 3) * at.length;
    };
    instanced(columnGeometry(), mats.get("stone"), this.columns);
    instanced(stanchionGeometry(), mats.get("trim_brass"), this.stanchions);
    return tris;
  }
}

/* ---------------------------------------------------------------- shell */

function buildShell(arch: Arch, scene: Scene, mats: Materials, plan: Plan): void {
  const z0 = HALL_Z0;
  const z1 = HALL_Z1;
  const mid = (z0 + z1) / 2;
  const half = (z0 - z1) / 2;
  const floor = new Mesh(new PlaneGeometry(HALF_W * 2, z0 - z1), mats.floor());
  floor.position.set(0, 0, mid);
  floor.rotation.x = -Math.PI / 2;
  floor.frustumCulled = false;
  scene.add(floor);
  /* the side walls, the wall at the entrance and the one behind the stage, to above the ceiling */
  const wy = (WALL_H + 0.6) / 2;
  for (const sx of [-1, 1]) arch.shell.plane([sx * WALL_FACE, wy, mid], [0, 0, half], [0, wy, 0], [-sx, 0, 0]);
  arch.shell.plane([0, wy, z0], [WALL_FACE + 0.4, 0, 0], [0, wy, 0], [0, 0, -1]);
  arch.shell.plane([0, wy, ST_Z1], [WALL_FACE, 0, 0], [0, wy, 0], BACK);

  /* fluted columns: a pair across the hall in each gap between exhibits, and at both ends */
  for (const z of plan.columns) for (const sx of [-1, 1]) arch.columns.push([sx * COL_X, 0, z]);
  for (const sx of [-1, 1]) {
    arch.columns.push([sx * COL_X, 0, 4]);
    arch.columns.push([sx * COL_X, 0, HALL_Z1 + 2]);
  }
  for (const p of arch.columns) arch.contactDisc([p[0], 0.006, p[2]], 0.52, 1.25, 0.6);
  buildWalls(arch);
  buildCeiling(arch);
  /* the architrave around the hall opening under the marquee: jambs and lintel with a moulded face */
  const stone = arch.mb("stone");
  const hh = (4.78 - 0.36) / 2;
  stone.sweepRect(PROF_ARCHITRAVE, [0, hh, MQ_Z], RIGHT, UP, BACK, 6.28, hh, WHITE, 11);
  for (const sx of [-1, 1]) stone.bevelBox([sx * 6.62, 0.3, MQ_Z + 0.1], [0.8, 0.6, 0.3], 0.02);
  /* the shadows under the wash cans either side of each exhibit */
  for (const bay of plan.bays) {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) arch.contactRect([sx * 6.3, 0.006, bay.z + sz * 2.6], RIGHT, BACK, UP, 0.25, 0.25, 0.4, 0.65);
  }
}

function buildWalls(arch: Arch): void {
  const z0 = HALL_Z0;
  const z1 = HALL_Z1;
  const zs = ST_Z0;
  const stone = arch.mb("stone");
  const wood = arch.mb("wood_dark");
  const brass = arch.mb("trim_brass");
  const corniceY = WALL_H - 0.95;
  for (const sx of [-1, 1]) {
    const N: V3 = [-sx, 0, 0];
    const x = sx * WALL_FACE;
    /* runs that stop where the stage deck starts */
    stone.sweepLine(PROF_SKIRTING, [x, 0, z0], [x, 0, zs], N, UP);
    wood.sweepLine(PROF_DADO, [x, DADO_Y - 0.08, z0], [x, DADO_Y - 0.08, zs], N, UP);
    /* wainscot: a plain wood field with raised panels */
    wood.sweepLine([[0, 0.41], [0.03, 0.41], [0.03, DADO_Y - 0.08], [0, DADO_Y - 0.08]], [x, 0, z0], [x, 0, zs], N, UP);
    const cells = Math.floor((z0 - zs) / 1.75);
    const cw = (z0 - zs) / cells;
    const cy = (0.41 + DADO_Y - 0.08) / 2;
    const ph = (DADO_Y - 0.08 - 0.41) / 2 - 0.1;
    const pw = cw / 2 - 0.17;
    for (let i = 0; i < cells; i++) {
      const zc = z0 - cw * (i + 0.5);
      wood.sweepRect(beadOff(0.03), [x, cy, zc], BACK, UP, N, pw, ph);
      wood.plane([x - sx * 0.034, cy, zc], [0, 0, pw], [0, ph, 0], N);
    }
    /* picture rail and cornice (the cornice also runs along the stage) */
    stone.sweepLine(PROF_RAIL, [x, RAIL_Y, z0], [x, RAIL_Y, zs], N, UP);
    brass.sweepLine(PROF_BEAD, [x, RAIL_Y + 0.045, z0], [x, RAIL_Y + 0.045, zs], v3.mul(N, 1.05), UP);
    stone.sweepLine(PROF_CORNICE, [x, corniceY, z0], [x, corniceY, z1], N, UP);
    brass.sweepLine(PROF_BEAD, [x, corniceY + 0.115, z0], [x, corniceY + 0.115, z1], v3.mul(N, 1.07), UP);
    /* a pilaster behind each column, and tall panels in between */
    const pz = arch.columns
      .filter((p) => Math.sign(p[0]) === sx && p[2] > zs + 1)
      .map((p) => p[2])
      .sort((a, b) => b - a);
    for (const z of pz) {
      const dx = -sx;
      stone.bevelBox([x + dx * 0.075, 0.2, z], [0.15, 0.4, 1.3], 0.015);
      stone.bevelBox([x + dx * 0.07, (0.4 + CEIL_Y - 1.1) / 2, z], [0.14, CEIL_Y - 1.5, 1], 0.015);
      stone.bevelBox([x + dx * 0.085, CEIL_Y - 0.55, z], [0.17, 0.2, 1.2], 0.015);
      stone.bevelBox([x + dx * 0.1, CEIL_Y - 0.3, z], [0.2, 0.3, 1.3], 0.02);
    }
    const edges = [...pz, zs + 0.3];
    for (let i = 0; i < edges.length - 1; i++) {
      const za = edges[i] - 0.95;
      const zb = edges[i + 1] + (i + 1 < edges.length - 1 ? 0.95 : 0.3);
      const ln = za - zb;
      if (ln < 2) continue;
      const hw = ln / 2 - 0.25;
      const hh = (PANEL_Y1 - PANEL_Y0) / 2;
      const c: V3 = [x, (PANEL_Y1 + PANEL_Y0) / 2, (za + zb) / 2];
      stone.sweepRect(PROF_PANEL, c, BACK, UP, N, hw, hh);
      stone.sweepRect(PROF_BEAD, c, BACK, UP, N, hw - 0.18, hh - 0.18);
    }
    /* the wall's shadow on the floor, and the cornice's on the wall */
    arch.contactStrip([x, 0.006, z0], [x, 0.006, z1], N, 1.1, 0.6, UP);
    arch.contactStrip([x - sx * 0.006, corniceY, z0], [x - sx * 0.006, corniceY, z1], DOWN, 1.3, 0.55, N);
  }
  /* the wall at the entrance */
  const Ne: V3 = [0, 0, -1];
  stone.sweepLine(PROF_SKIRTING, [-WALL_FACE, 0, z0], [WALL_FACE, 0, z0], Ne, UP);
  wood.sweepLine(PROF_DADO, [-WALL_FACE, DADO_Y - 0.08, z0], [WALL_FACE, DADO_Y - 0.08, z0], Ne, UP);
  stone.sweepLine(PROF_CORNICE, [-WALL_FACE, corniceY, z0], [WALL_FACE, corniceY, z0], Ne, UP);
}

/** The coffered ceiling: a field with beams across and along it, and a bead inside each coffer. */
function buildCeiling(arch: Arch): void {
  const wall = arch.mb("wall");
  const z0 = HALL_Z0;
  const z1 = HALL_Z1;
  const lenZ = z0 - z1;
  const mid = (z0 + z1) / 2;
  wall.plane([0, CEIL_Y, mid], [WALL_FACE + 0.2, 0, 0], [0, 0, lenZ / 2], DOWN);
  const bw = 0.32;
  const bh = 0.36;
  const by = CEIL_Y - bh / 2;
  const nz = Math.round(lenZ / 4);
  for (let k = 0; k <= nz; k++) wall.bevelBox([0, by, z0 - 4 * k], [WALL_FACE * 2, bh, bw], 0.025);
  for (const sx of [-2.33, 2.33]) wall.bevelBox([sx, by, mid], [bw, bh, lenZ], 0.025);
  const xs = [-6.38, -2.49, -2.17, 2.17, 2.49, 6.38];
  for (let k = 0; k < nz; k++) {
    const za = z0 - 4 * k - bw / 2;
    const zb = z0 - 4 * (k + 1) + bw / 2;
    for (let c = 0; c < 3; c++) {
      const xa = xs[c * 2];
      const xb = xs[c * 2 + 1];
      wall.sweepRect(PROF_BEAD, [(xa + xb) / 2, CEIL_Y, (za + zb) / 2], RIGHT, BACK, DOWN, (xb - xa) / 2 - 0.12, (za - zb) / 2 - 0.12);
    }
  }
}

/* ---------------------------------------------------------------- per exhibit */

/**
 * A picture frame (a moulded gilt profile with a dark inner slip, and a cream mat board with a
 * bevelled window) around a w x h picture centred at (PIC_X, cy, zc). The picture plane sits 0.08 m
 * off the wall; the frame's crest stands 0.17 m off it.
 */
function frame(arch: Arch, cy: number, zc: number, w: number, h: number): void {
  const N: V3 = [-1, 0, 0];
  const c: V3 = [WALL_FACE, cy, zc];
  const hw = w / 2;
  const hh = h / 2;
  const fw = hw + MAT_B;
  const fh = hh + MAT_B;
  arch.mb("frame").sweepRect(PROF_FRAME_OUTER, c, BACK, UP, N, fw, fh);
  arch.mb("frame_step").sweepRect(PROF_FRAME_INNER, c, BACK, UP, N, fw, fh);
  /* mat board: a bevelled window, then a face that darkens under the frame's lip */
  const mat = arch.mb("mat_board");
  mat.sweepRect([[0.08, 0], [0.096, 0.014]], c, BACK, UP, N, hw, hh);
  mat.sweepRect([[0.096, 0.014], [0.096, 0.062]], c, BACK, UP, N, hw, hh, grey(0.8));
  mat.sweepRect([[0.096, 0.062], [0.096, 0.078]], c, BACK, UP, N, hw, hh, grey(0.68));
  mat.sweepRect([[0.096, 0.078], [0.096, MAT_B]], c, BACK, UP, N, hw, hh, [0.52, 0.5, 0.5, 1]);
  /* the shadow the frame throws on the wall, a little below it */
  arch.contactRect([WALL_FACE - 0.006, cy - 0.07, zc], BACK, UP, N, fw + 0.02, fh + 0.02, 0.26, 0.38);
}

/** The plinth (moulded foot, die, moulded cap, wood top) and the leaning wooden plaque stand in front of an exhibit. */
function plinth(arch: Arch, z: number): void {
  const stone = arch.mb("stone");
  const cx = 4.75;
  const c: V3 = [cx, 0, z];
  stone.bevelBox([cx, 0.27, z], [0.98, 0.4, 2.78], 0.012);
  stone.sweepRect(PROF_PLINTH_FOOT, c, BACK, RIGHT, UP, 1.39, 0.49);
  stone.sweepRect(PROF_PLINTH_CAP, [cx, 0.47, z], BACK, RIGHT, UP, 1.39, 0.49);
  const wood = arch.mb("wood_dark");
  wood.bevelBox([cx, 0.585, z], [1.22, 0.07, 3.02], 0.015);
  arch.contactRect([cx, 0.006, z], BACK, RIGHT, UP, 1.45, 0.52, 0.5, 0.75);
  wood.xf = plaqueFrame(z);
  wood.bevelBox([0, 0.56, -0.1], [2.9, 1.2, 0.14], 0.02);
  wood.xf = null;
}

/** The leaning plaque stand's frame in front of the exhibit at z: the plate sits on it (layout.gd `plaque_rot`, `plaque_org`). */
export function plaqueFrame(z: number): Matrix4 {
  return new Matrix4().makeRotationY(-Math.PI / 2).multiply(new Matrix4().makeRotationX(PLAQUE_LEAN)).setPosition(PLAQUE_X, PLAQUE_Y, z);
}

/** Four brass stanchions with a draped velvet rope between them, along an exhibit's pictures. */
function stanchions(arch: Arch, z: number, boxW: number): void {
  const e = boxW / 2 - 0.1;
  const px = 3;
  const tops: V3[] = [];
  for (const pz of [-e, -e / 3, e / 3, e]) {
    arch.stanchions.push([px, 0, z + pz]);
    arch.contactDisc([px, 0.006, z + pz], 0.17, 0.5, 0.75);
    tops.push([px, 0.79, z + pz]);
  }
  const velvet = arch.mb("velvet");
  for (let i = 0; i < 3; i++) {
    const along = v3.norm(v3.sub(tops[i + 1], tops[i]));
    const a = v3.add(tops[i], v3.mul(along, 0.03));
    const c = v3.sub(tops[i + 1], v3.mul(along, 0.03));
    const span = v3.len(v3.sub(c, a));
    const sag = 0.2;
    const kk = 2.4;
    const den = Math.cosh(kk * span * 0.5) - 1;
    const pts: V3[] = [];
    for (let s = 0; s <= 12; s++) {
      const t = s / 12;
      const drop = sag * (1 - (Math.cosh(kk * (t - 0.5) * span) - 1) / den);
      pts.push([a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t - drop, a[2] + (c[2] - a[2]) * t]);
    }
    velvet.tube(pts, 0.024, 6);
    /* the rope's soft shadow on the floor */
    arch.contactRect([(a[0] + c[0]) / 2, 0.006, (a[2] + c[2]) / 2], BACK, RIGHT, UP, span / 2 - 0.1, 0.02, 0.12, 0.3);
  }
}

/** A light aimed at a picture: where it hangs and where it lands. */
export interface ArtLight {
  sx: number;
  sy: number;
  sz: number;
  tx: number;
  ty: number;
  tz: number;
}

/** A picture on the wall and what its shader reads. */
export interface Picture {
  bay: number;
  url: string;
  /** Where along the hall it hangs. */
  z: number;
  /** 0 not asked for, 1 loading, 2 on the GPU. */
  state: 0 | 1 | 2;
  map: IUniform<Texture | null>;
  /** 0..1: fades the image in once it has loaded. */
  shown: IUniform<number>;
  /** Brightness (the show sets it; 1 is the source image). */
  level: IUniform<number>;
  video: IUniform<Texture | null>;
  videoMix: IUniform<number>;
  /** The part of the video that fills the frame: uv scale in xy; z is 1 once set. */
  videoUv: IUniform<Vector4>;
  /** Width over height. */
  aspect: number;
}

export interface BayBuild {
  artLights: ArtLight[];
  /** Each picture: its centre on the wall and its size, and its brightness uniform. */
  frames: { y: number; z: number; w: number; h: number; level: IUniform<number> }[];
  /** The exhibit's pictures; the first is the lead one (the one a video plays in). */
  pictures: Picture[];
}

export interface Hall {
  bays: BayBuild[];
  pictures: Picture[];
  /** Triangles in the static architecture. */
  triangles: number;
}

/**
 * Build the hall into the scene. `images[b]` are exhibit b's files under /public, in the order the
 * plan's pictures are in. The pictures themselves load later, nearest first (PictureLoader).
 */
export function buildHall(scene: Scene, mats: Materials, solids: Solids, plan: Plan, images: string[][]): Hall {
  const arch = new Arch();
  buildShell(arch, scene, mats, plan);

  /* the long rails the art lights hang from (fixtures.gd) */
  const S = SURFACES;
  const railLen = HALL_Z0 - ST_Z0;
  for (const sx of [-1, 1]) solids.box(0.28, 0.28, railLen, sx * 3.6, TRUSS_Y + 0.5, (HALL_Z0 + ST_Z0) / 2, S.steel);

  const pictures: Picture[] = [];
  const bays: BayBuild[] = plan.bays.map((bay, b) => {
    const out: BayBuild = { artLights: [], frames: [], pictures: [] };
    /* the truss over the exhibit, the blinder housings, the wash cans on the floor */
    for (const dz of [-0.6, 0.6]) solids.box(HALF_W * 2, 0.28, 0.28, 0, TRUSS_Y + 0.5, bay.z + dz, S.steel);
    for (const sx of [-1, 1]) {
      solids.box(0.7, 0.3, 0.28, sx * 5.8, 7.2, bay.z, S.steel);
      solids.box(0.04, WALL_H - 7.35, 0.04, sx * 5.8, (WALL_H + 7.35) / 2, bay.z, S.steel);
      for (const sz of [-1, 1]) {
        const pz = bay.z + sz * 2.6;
        solids.box(0.46, 0.06, 0.4, sx * 6.25, 0.03, pz, S.steel);
        solids.box(0.3, 0.42, 0.28, sx * 6.34, 0.32, pz, S.steel, 0, 0, -sx * 0.75);
      }
    }
    bay.pics.forEach((pic, i) => {
      const url = images[b]?.[i];
      if (!url) return;
      const y = ART_CY + pic.cy;
      const z = bay.z + pic.cx;
      const p: Picture = { bay: b, url, z, state: 0, map: { value: null }, shown: { value: 0 }, level: { value: 0.97 }, video: { value: null }, videoMix: { value: 0 }, videoUv: { value: new Vector4(1, 1, 0, 0) }, aspect: pic.w / pic.h };
      const quad = new Mesh(new PlaneGeometry(pic.w, pic.h), new ShaderMaterial({ ...artShader, uniforms: { map: p.map, shown: p.shown, level: p.level, video: p.video, videoMix: p.videoMix, videoUv: p.videoUv }, toneMapped: false }));
      quad.position.set(PIC_X, y, z);
      quad.rotation.y = -Math.PI / 2;
      scene.add(quad);
      pictures.push(p);
      out.pictures.push(p);
      out.frames.push({ y, z, w: pic.w, h: pic.h, level: p.level });
      frame(arch, y, z, pic.w, pic.h);
      /* the spots on the picture: two for the lead one */
      const nsp = i === 0 ? 2 : 1;
      for (let k = 0; k < nsp; k++) {
        const off = nsp === 1 ? 0 : (k === 0 ? -1 : 1) * pic.w * 0.28;
        const light = { sx: 3.6, sy: 8.1, sz: z + off * 1.5, tx: PIC_X, ty: y, tz: z + off };
        out.artLights.push(light);
        solids.box(0.16, 0.1, 0.16, light.sx, TRUSS_Y + 0.34, light.sz, S.steel);
      }
    });
    plinth(arch, bay.z);
    stanchions(arch, bay.z, bay.w);
    return out;
  });

  return { bays, pictures, triangles: arch.flush(scene, mats) };
}

/**
 * Loads the pictures as the visitor nears them: the exhibits within `REACH` of where the camera is
 * along the hall, nearest first, two at a time. Each fades in over a dark board once it is on the GPU.
 */
export class PictureLoader {
  private active = 0;
  /** How far ahead and behind (metres along the hall) pictures are fetched. */
  static readonly REACH = 26;

  constructor(
    private mats: Materials,
    private pictures: Picture[],
  ) {}

  /** `z`: where the camera is, or is heading, along the hall. */
  update(z: number, dt: number): void {
    for (const p of this.pictures) {
      if (p.state === 2 && p.shown.value < 1) p.shown.value = Math.min(1, p.shown.value + dt * 3);
    }
    while (this.active < 2) {
      let best: Picture | null = null;
      for (const p of this.pictures) {
        if (p.state !== 0 || Math.abs(p.z - z) > PictureLoader.REACH) continue;
        if (!best || Math.abs(p.z - z) < Math.abs(best.z - z)) best = p;
      }
      if (!best) return;
      const p = best;
      p.state = 1;
      this.active++;
      const tex = this.mats.image(p.url, true, false);
      this.mats.settled().then(() => {
        p.map.value = tex;
        p.state = 2;
        this.active--;
      });
    }
  }

  /** How many pictures are on the GPU. */
  get loaded(): number {
    return this.pictures.reduce((n, p) => n + (p.state === 2 ? 1 : 0), 0);
  }
}
