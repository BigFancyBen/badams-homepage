import { clamp, fposmod, lerp, smoothstep, type Beat } from "./beat";
import { hash01, type Fixtures } from "./fixtures";
import type { BayBuild } from "./hall";
import type { Lite } from "./materials";
import { clipLen, TRUSS_Y, type Plan } from "./hallPlan";

/**
 * The light show along the gallery wall: per exhibit two moving heads, four wall-washing pars, the
 * beams that land on each picture, the frame washes and the blinders; the lasers across the hall
 * on a drop; and what happens at the exhibit in view (the party dims and a warm white spot comes
 * up). A port of museum/scripts/show.gd: a pure function of the beat and the focused exhibit.
 */

const WARM_R = 1;
const WARM_G = 0.86;
const WARM_B = 0.62;
const TAU = Math.PI * 2;
/** No hall laser within this far of the exhibit in view: it would cut across the pictures. */
const LASER_CLEAR = 26;

function hsv(h: number, s: number, v: number): [number, number, number] {
  const i = Math.floor(h * 6);
  const f = h * 6 - i;
  const p = v * (1 - s);
  const q = v * (1 - f * s);
  const t = v * (1 - (1 - f) * s);
  switch (((i % 6) + 6) % 6) {
    case 0:
      return [v, t, p];
    case 1:
      return [q, v, p];
    case 2:
      return [p, v, t];
    case 3:
      return [p, q, v];
    case 4:
      return [t, p, v];
    default:
      return [v, p, q];
  }
}

/** Shades of red, crimson to hot red, cycling with h (fixtures.gd `rainbow`). Writes into `out`. */
export function reds(h: number, out: Float32Array): void {
  const k = 0.5 + 0.5 * Math.sin(h * TAU * 2);
  const c = hsv(fposmod(lerp(0.985, 1, k), 1), 0.95, lerp(0.6, 1, k));
  out[0] = c[0];
  out[1] = c[1];
  out[2] = c[2];
}

export class BayShow {
  private focusW: Float32Array;
  /** Per exhibit: its two reds, as r g b r g b. */
  private pal: Float32Array;
  private tx = 0;
  private tz = 0;

  constructor(
    private plan: Plan,
    private bays: BayBuild[],
    private lite: Lite,
  ) {
    const n = plan.bays.length;
    this.focusW = new Float32Array(n);
    this.pal = new Float32Array(n * 6);
    for (let b = 0; b < n; b++) {
      const vv = (b % 4) * 0.06;
      this.pal.set(hsv(0, 0.92, 1 - vv), b * 6);
      this.pal.set(hsv(0.985, 1, 0.62 + vv), b * 6 + 3);
    }
  }

  /** `focus` is the exhibit in view, or -1. */
  update(bt: Beat, fx: Fixtures, focus: number): void {
    for (let b = 0; b < this.plan.bays.length; b++) this.bay(bt, fx, b, focus);
    this.lasers(bt, fx, focus);
    const spot = this.lite.ltSpotCol.value;
    if (focus >= 0) {
      const z = this.plan.bays[focus].z;
      const fe = smoothstep(0, 1, this.focusW[focus]) * 2.4;
      const dx = 5.6 - 1.5;
      const dy = 1 - 8;
      const l = Math.hypot(dx, dy);
      this.lite.ltSpotPos.value.set(1.5, 8, z, 17);
      this.lite.ltSpotDir.value.set(dx / l, dy / l, 0, this.lite.ltSpotDir.value.w);
      spot.set(WARM_R * fe, WARM_G * fe, WARM_B * fe, 1);
    } else {
      spot.set(0, 0, 0, 1);
    }
  }

  private moverTarget(bt: Beat, b: number, k: number, z: number, sx: number): void {
    const beat = bt.beat;
    let dx: number;
    let dz: number;
    if (bt.isDrop) {
      const fig = Math.floor(bt.dbar) % 4;
      if (fig === 0) {
        const a = Math.sin((beat * TAU) / 4);
        dx = sx * (1.5 + 4.5 * (0.5 + 0.5 * a));
        dz = 6 * a * sx;
      } else if (fig === 1) {
        const a = beat * Math.PI;
        dx = 4.5 * Math.cos(a);
        dz = 6 * Math.sin(a) * sx;
      } else if (fig === 2) {
        dx = sx * 5 * Math.sin(beat * Math.PI);
        dz = 5 * Math.sin((beat * TAU) / 4 + k * Math.PI);
      } else {
        const st = beat * 2;
        const i0 = Math.floor(st);
        const ease = smoothstep(0, 0.3, st - i0);
        const ax = (hash01(i0 + k * 7 + b) * 2 - 1) * 6;
        const az = (hash01(i0 + k * 3 + b * 5 + 91) * 2 - 1) * 6;
        const bx = (hash01(i0 - 1 + k * 7 + b) * 2 - 1) * 6;
        const bz = (hash01(i0 - 1 + k * 3 + b * 5 + 91) * 2 - 1) * 6;
        dx = lerp(bx, ax, ease);
        dz = lerp(bz, az, ease);
      }
    } else if (bt.e > 0.5) {
      dx = sx * (2.5 + 3 * Math.sin((beat * TAU) / 8 + b * 0.4));
      dz = 5 * Math.sin((beat * TAU) / 16 + k * Math.PI);
    } else {
      const ph = (beat * TAU) / 32;
      dx = sx * (3.5 + 2.5 * Math.sin(ph + b * 0.7));
      dz = 4 * Math.sin(ph * 0.5 + k * Math.PI);
    }
    this.tx = clamp(dx, -6.3, 6.3);
    this.tz = z + dz;
  }

  private parLevel(bt: Beat, b: number, k: number): number {
    const beat = bt.beat;
    let v: number;
    if (bt.isDrop) {
      const st = beat * 2;
      const on = (Math.floor(st) + b + k) % 4 === 0;
      v = (on ? 0.9 * Math.exp(-fposmod(st, 1) * 2.5) : 0) + 0.3 + 0.2 * bt.kp;
    } else if (bt.e > 0.5) {
      const on = (Math.floor(beat) + k) % 4 === 0;
      v = (on ? 0.55 * Math.exp(-fposmod(beat, 1) * 3) : 0) + 0.18 + 0.2 * bt.kp;
    } else {
      v = 0.22 + 0.16 * Math.sin((beat * TAU) / 16 + b * 0.6 + k * 1.2);
    }
    return v + bt.build * 0.4 * bt.kp;
  }

  private bay(bt: Beat, fx: Fixtures, b: number, focus: number): void {
    const { beat, e, kp, black } = bt;
    const z = this.plan.bays[b].z;
    const p = this.pal;
    const o6 = b * 6;
    this.focusW[b] = lerp(this.focusW[b], b === focus ? 1 : 0, 1 - Math.exp(-bt.dt * 3));
    const fw = this.focusW[b];
    /* eased focus: the red party turns to warm white */
    const fe = smoothstep(0, 1, fw);
    const party = (1 - fw * 0.85) * black;
    const alt = bt.isDrop ? Math.floor(beat / 2) % 2 : 0;
    /* beams are wide and soft in a break, tight and hard in a drop */
    const wd = lerp(1.45, 0.72, clamp(e, 0, 1));

    /* moving heads */
    for (let k = 0; k < 2; k++) {
      const sx = k === 0 ? 1 : -1;
      const ox = sx * 3.6;
      const oy = TRUSS_Y - 0.1;
      this.moverTarget(bt, b, k, z, sx);
      /* in view: the beams drop to a soft pool on the floor in front of the picture */
      const tx = lerp(this.tx, 5, fe);
      const tz = lerp(this.tz, z + sx * 3.4, fe);
      const c = (k + alt) % 2 === 0 ? o6 : o6 + 3;
      const cr = lerp(p[c], WARM_R, fe);
      const cg = lerp(p[c + 1], WARM_G, fe);
      const cb = lerp(p[c + 2], WARM_B, fe);
      const lvl = lerp((0.3 + 0.5 * e) * (0.7 + 0.5 * kp * e) * black, 0.26, fe);
      let dx = tx - ox;
      let dy = -oy;
      let dz = tz - z;
      const dist = Math.hypot(dx, dy, dz);
      dx /= dist;
      dy /= dist;
      dz /= dist;
      const r = dist * (k === 0 ? 0.06 : 0.12) * wd;
      let s = lvl * 0.55;
      fx.cone(ox, oy, z, dx, dy, dz, dist, r, cr * s, cg * s, cb * s);
      s = lvl * 0.13;
      fx.cone(ox, oy, z, dx, dy, dz, dist, r * 2.4, cr * s, cg * s, cb * s);
      s = lvl * 0.7;
      fx.glowFloor(tx, 0, tz, r * 3, cr * s, cg * s, cb * s);
      s = lvl * 2.4;
      fx.glowFloor(tx, 0, tz, r, cr * s, cg * s, cb * s);
      s = lvl * 3;
      fx.head(ox, oy, z, dx, dy, dz, cr * s, cg * s, cb * s);
      s = lvl * 3.2;
      fx.glowBB(ox + dx * 0.34, oy + dy * 0.34, z + dz * 0.34, 0.85, cr * s, cg * s, cb * s);
    }

    /* pars: uplights washing the walls, chasing on beats */
    for (let k = 0; k < 4; k++) {
      const sx = k % 2 === 0 ? 1 : -1;
      const pz = z + (k < 2 ? 1 : -1) * 2.6;
      const c = k % 2 === 0 ? o6 : o6 + 3;
      const v = this.parLevel(bt, b, k) * party;
      fx.washUp(sx * 6.97, 0.3, pz, sx, 5, 7.6, p[c] * v * 1.1, p[c + 1] * v * 1.1, p[c + 2] * v * 1.1);
      fx.glowBB(sx * 6.48, 0.52, pz, 0.55, p[c] * v * 1.3, p[c + 1] * v * 1.3, p[c + 2] * v * 1.3);
    }

    /* the fixtures aimed at the frames: red beams landing on the art, warm white in view */
    const ar = lerp(p[o6], WARM_R, fe);
    const ag = lerp(p[o6 + 1], WARM_G, fe);
    const ab = lerp(p[o6 + 2], WARM_B, fe);
    const alv = (1 + 0.5 * kp * e) * (0.5 + 0.5 * black) * (1 - fe) + 0.45 * fe;
    const build = this.bays[b];
    for (const a of build.artLights) {
      let dx = a.tx - a.sx;
      let dy = a.ty - a.sy;
      let dz = a.tz - a.sz;
      const al = Math.hypot(dx, dy, dz);
      dx /= al;
      dy /= al;
      dz /= al;
      fx.cone(a.sx, a.sy, a.sz, dx, dy, dz, al, al * 0.075, ar * alv, ag * alv, ab * alv);
      fx.cone(a.sx, a.sy, a.sz, dx, dy, dz, al, al * 0.17, ar * alv * 0.3, ag * alv * 0.3, ab * alv * 0.3);
      fx.head(a.sx - dx * 0.23, a.sy - dy * 0.23, a.sz - dz * 0.23, dx, dy, dz, ar * alv * 3, ag * alv * 3, ab * alv * 3, 0.8);
      fx.glowBB(a.sx + dx * 0.04, a.sy + dy * 0.04, a.sz + dz * 0.04, 0.55, ar * alv * 3.2, ag * alv * 3.2, ab * alv * 3.2);
    }
    const wl = (0.65 + 0.25 * kp * e) * (0.4 + 0.6 * black);
    const wr = lerp(p[o6], WARM_R, fe * 0.7) * wl;
    const wg = lerp(p[o6 + 1], WARM_G, fe * 0.7) * wl;
    const wb = lerp(p[o6 + 2], WARM_B, fe * 0.7) * wl;
    /* a picture's brightness follows the room lightly, never past the source image */
    const level = 0.95 + 0.04 * kp * e;
    for (const f of build.frames) {
      /* the soft red falloff on the mat and the wall around the frame; the picture stays in front of it */
      fx.glowWall(6.93, f.y, f.z, 1, f.w + 3.2, f.h + 3.2, wr, wg, wb);
      fx.glowFloor(6.1, 0, f.z, f.w * 0.9, wr * 0.5, wg * 0.5, wb * 0.5);
      f.level.value = level;
    }
    /* a standing wash over the whole bay, thinning when it is in view (the warm light takes over) */
    const sw = (0.2 + 0.1 * kp * e) * (0.55 + 0.45 * black) * (1 - 0.6 * fe);
    fx.glowWall(6.965, 3.6, z, 1, 9, 7.6, p[o6] * sw, p[o6 + 1] * sw, p[o6 + 2] * sw);
    if (fe > 0.01) {
      fx.glowWall(6.97, 2.9, z, 1, 13, 6, WARM_R * 0.16 * fe, WARM_G * 0.16 * fe, WARM_B * 0.16 * fe);
      fx.glowFloor(4.2, 0, z, 7, WARM_R * 0.1 * fe, WARM_G * 0.1 * fe, WARM_B * 0.1 * fe);
    }

    /* blinders and strobes: a white-hot core in a red halo, which also flashes the room */
    let bl = 0;
    if (bt.isDrop) {
      bl = bt.down;
      if (Math.floor(bt.dbar) % 8 === 7) bl = fposmod(beat * 4, 1) < 0.35 ? 1 : 0;
    } else if (bt.build > 0.3) {
      bl = fposmod(beat * (2 + bt.build * 6), 1) < 0.3 ? bt.build * 0.7 : 0;
    } else if (e > 0.5) {
      bl = kp * 0.12;
    }
    bl *= 1 - fw * 0.9;
    const bs = bl * 2.4;
    const size = 2.6 + 2.2 * bl;
    fx.glowBB(-5.8, 7.05, z, size, lerp(p[o6], 1, 0.3) * bs, lerp(p[o6 + 1], 1, 0.3) * bs, lerp(p[o6 + 2], 1, 0.3) * bs);
    fx.glowBB(5.8, 7.05, z, size, lerp(p[o6 + 3], 1, 0.3) * bs, lerp(p[o6 + 4], 1, 0.3) * bs, lerp(p[o6 + 5], 1, 0.3) * bs);
  }

  /** Cross-hall lasers from the truss on the drop. */
  private lasers(bt: Beat, fx: Fixtures, focus: number): void {
    if (!bt.isDrop) return;
    const beat = bt.beat;
    const bays = this.plan.bays;
    for (let bi = 0; bi < bays.length; bi += 3) {
      if (focus >= 0 && Math.abs(bays[bi].z - bays[focus].z) < LASER_CLEAR) continue;
      const oy = TRUSS_Y - 0.2;
      const oz = bays[bi].z;
      const zd = Math.floor(bi / 3) % 2 === 0 ? -1 : 1;
      const hot = (Math.floor(bt.dbar) + bi) % 2 === 0;
      const r = hot ? 1 : 0.8;
      const g = hot ? 0.08 : 0.02;
      const b = hot ? 0.06 : 0.1;
      const sweep = Math.sin((beat * TAU) / 8) * 0.35;
      const hl = Math.hypot(0.15, 1);
      fx.head(0, oy - 0.1, oz, 0, -0.15 / hl, zd / hl, r * 0.6, g * 0.6, b * 0.6, 0.55);
      for (let k = 0; k < 7; k++) {
        const yaw = (k - 3) * 0.14 * (0.6 + 0.4 * Math.sin(beat * Math.PI * 0.5)) + sweep;
        const pitch = -0.12 + 0.1 * Math.sin((beat * TAU) / 4 + k * 0.7);
        const dx = Math.sin(yaw) * Math.cos(pitch);
        const dy = Math.sin(pitch);
        const dz = zd * Math.cos(yaw) * Math.cos(pitch);
        fx.stick(0, oy, oz, dx, dy, dz, clipLen(0, oy, dx, dy, 24), 0.03, r * 1.3, g * 1.3, b * 1.3);
      }
    }
  }
}
