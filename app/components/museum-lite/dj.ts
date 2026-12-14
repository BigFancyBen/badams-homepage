import { BoxGeometry, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, ShaderMaterial, SphereGeometry, Vector2, Vector3, type Scene } from "three";
import type { Song } from "../museum/songs";
import { clamp, fposmod, smoothstep, type Beat } from "./beat";
import { hash01 } from "./fixtures";
import type { Lite } from "./materials";
import { solidShader } from "./shaders";
import { SURFACES, type Solids } from "./solids";

/**
 * The stage DJ, a port of museum/scripts/stage_dj.gd: a beat-synced dancer rigged in code as a
 * small skeleton (pelvis, spine, neck and head, upper and lower arms, thighs and shins, feet) drawn
 * as 22 boxes in one instanced mesh plus a sphere head, in dark clothes with a red rim from the
 * screen behind. A "move" is a function of the beat that fills a parameter vector (hips, spine,
 * head, hand and foot targets); arms and legs are solved with two-bone IK. The move is picked per
 * two-bar unit from a list per song section, and eased in over 1.5 beats from the move before it.
 * Section overrides: both hands up on the last bar of the break and on a drop's phrase starts, and
 * a jump on the drop. Everything is a pure function of song time.
 * Coordinates are relative to O = (0, riser top, booth z); the DJ faces +z (the crowd).
 */

/* the parameter vector */
const HX = 0;
const HY = 1;
const HZ = 2;
const HYAW = 3;
const HROLL = 4;
/** Spine pitch (positive leans forward). */
const SP = 5;
const SR = 6;
const SYAW = 7;
/** Head pitch (positive nods down). */
const HDP = 8;
const HDR = 9;
const HDY = 10;
/** Left hand target xyz (the viewer's left, -x). */
const LH = 11;
const RH = 14;
/** Elbow out. */
const ELB = 17;
/** Left foot: offset x, lift y, offset z. */
const LF = 18;
const RF = 21;
const NP = 24;

/* moves */
const G_TWO = 0;
const G_SIDE = 1;
const G_FADER = 2;
const G_BOUNCE = 3;
const G_POINT = 4;
const I_NOD = 5;
const I_MIX = 6;
const I_LEAN = 7;
const B_ARM = 8;
const B_BOTH = 9;
const D_PUMP = 10;
const D_ALT = 11;
const D_UP = 12;
const D_WIDE = 13;
const M_UP = 14;
const LISTS: Record<string, number[]> = {
  groove: [G_TWO, G_SIDE, G_FADER, G_BOUNCE, G_POINT],
  intro: [I_NOD, I_MIX, I_LEAN],
  outro: [I_NOD, I_MIX, I_LEAN],
  break: [B_ARM, B_BOTH],
  drop: [D_PUMP, D_ALT, D_UP, D_WIDE],
};

const BODY_Z = -0.1;
const HIP_H = 0.9;
const UARM = 0.36;
const FARM = 0.34;
const THIGH = 0.47;
const SHIN = 0.47;
const N_INST = 22;
const REST_Y = 1.04;
const EAR = [0.18, 1.7, 0];
const TAU = Math.PI * 2;
const PI = Math.PI;

const posmod = (a: number, n: number): number => ((a % n) + n) % n;
const bnc = (b: number): number => {
  const c = 0.5 + 0.5 * Math.cos(TAU * b);
  return c * c;
};

type Params = Float32Array;

function hand(p: Params, o: number, x: number, y: number, z: number): void {
  p[o] = x;
  p[o + 1] = y;
  p[o + 2] = z;
}

function knob(p: Params, o: number, b: number, cx: number, cz: number, spd: number): void {
  const a = TAU * b * spd;
  hand(p, o, cx + 0.03 * Math.cos(a), REST_Y + 0.004, cz + 0.03 * Math.sin(a));
}

/** The pose parameters of move `id` at beat b, into p. */
function move(p: Params, id: number, b: number, build: number): Params {
  p.fill(0);
  p[SP] = 0.2;
  hand(p, LH, -0.5, REST_Y, 0.34);
  hand(p, RH, 0.5, REST_Y, 0.34);
  p[ELB] = 0.7;
  const bn = bnc(b);
  const sinPb = Math.sin(PI * b);
  switch (id) {
    case G_TWO: {
      const s = Math.sin(PI * fposmod(b, 2));
      p[HX] = 0.07 * s;
      p[HROLL] = -0.05 * s;
      p[HY] = -0.05 * bn;
      p[SYAW] = 0.1 * s;
      p[SP] = 0.22 + 0.04 * bn;
      p[HDP] = 0.1 * bn;
      p[HDR] = 0.05 * s;
      p[LF + 1] = 0.11 * Math.max(0, s);
      p[RF + 1] = 0.11 * Math.max(0, -s);
      knob(p, LH, b, -0.1, 0.28, 0.5);
      hand(p, RH, EAR[0], EAR[1] + 0.015 * bn, EAR[2]);
      p[ELB] = 0.9;
      break;
    }
    case G_SIDE: {
      const sx = Math.sin((TAU * b) / 4);
      const vel = Math.cos((TAU * b) / 4);
      p[HX] = 0.16 * sx;
      p[HY] = -0.05 * bn;
      p[HROLL] = -0.05 * sx;
      p[SR] = 0.06 * sx;
      p[HDY] = 0.2 * sx;
      p[HDP] = 0.12 * bn;
      p[LF] = 0.16 * sx;
      p[RF] = 0.16 * sx;
      p[LF + 1] = 0.09 * Math.max(0, -vel);
      p[RF + 1] = 0.09 * Math.max(0, vel);
      p[SP] = 0.26;
      const a = TAU * b * 0.5;
      hand(p, LH, -0.58 + 0.035 * Math.cos(a), REST_Y, 0.34 + 0.035 * Math.sin(a));
      hand(p, RH, 0.5, REST_Y + 0.035 * Math.max(0, sinPb), 0.34);
      break;
    }
    case G_FADER: {
      const s8 = Math.sin((TAU * b) / 8);
      p[HX] = 0.04 * s8;
      p[HY] = -0.04 * bn;
      p[HROLL] = 0.04 * s8;
      p[SYAW] = 0.08 * s8;
      p[SP] = 0.28;
      p[HDP] = 0.1 * bn;
      p[HDR] = 0.08 * Math.sin((TAU * b) / 4);
      p[LF + 1] = 0.04 * Math.max(0, sinPb);
      p[RF + 1] = 0.04 * Math.max(0, -sinPb);
      knob(p, LH, b, -0.12, 0.26, 0.5);
      hand(p, RH, 0.16 * s8, REST_Y, 0.55);
      break;
    }
    case G_BOUNCE:
      p[HY] = -0.08 * bn;
      p[SP] = 0.3 + 0.06 * bn;
      p[HDP] = 0.22 * bn;
      p[SR] = 0.08 * sinPb;
      p[HROLL] = -0.04 * sinPb;
      p[LF + 1] = 0.05 * Math.max(0, sinPb);
      p[RF + 1] = 0.05 * Math.max(0, -sinPb);
      hand(p, LH, -0.58, REST_Y + 0.045 * Math.max(0, sinPb), 0.34);
      hand(p, RH, 0.58, REST_Y + 0.045 * Math.max(0, -sinPb), 0.34);
      break;
    case G_POINT: {
      const s2 = Math.sin(PI * fposmod(b, 2));
      p[HX] = 0.05 * s2;
      p[HY] = -0.05 * bn;
      p[HYAW] = -0.18;
      p[SYAW] = -0.12;
      p[SP] = 0.12;
      p[HDP] = 0.08 * bn;
      p[HDY] = -0.2;
      p[LF + 1] = 0.07 * Math.max(0, s2);
      p[RF + 1] = 0.07 * Math.max(0, -s2);
      knob(p, LH, b, -0.1, 0.28, 0.5);
      hand(p, RH, 0.6, 1.55 + 0.07 * bn, 0.5);
      p[ELB] = 0.4;
      break;
    }
    case I_NOD: {
      const nd = 0.5 + 0.5 * Math.cos(PI * b);
      p[HDP] = 0.13 * nd * nd;
      p[HX] = 0.03 * Math.sin((TAU * b) / 8);
      p[HY] = -0.02 * bn;
      p[SP] = 0.2;
      p[HDR] = 0.04 * Math.sin((TAU * b) / 8);
      knob(p, LH, b, -0.12, 0.27, 0.25);
      hand(p, RH, 0.1 * Math.sin((TAU * b) / 16), REST_Y, 0.55);
      break;
    }
    case I_MIX:
      p[HX] = 0.04 * Math.sin((TAU * b) / 8);
      p[HY] = -0.025 * bn;
      p[SP] = 0.12;
      p[HDR] = 0.12;
      p[HDP] = 0.05 + 0.05 * bn;
      p[SYAW] = 0.06 * Math.sin((TAU * b) / 8);
      hand(p, LH, -0.2 + 0.1 * Math.sin((TAU * b) / 8), REST_Y, 0.52);
      hand(p, RH, EAR[0], EAR[1], EAR[2]);
      p[ELB] = 0.9;
      break;
    case I_LEAN: {
      p[SP] = 0.36 + 0.03 * Math.sin((TAU * b) / 8);
      p[HDP] = 0.22;
      p[HY] = -0.03 - 0.02 * bn;
      p[HZ] = 0.03;
      const a2 = TAU * b * 0.25;
      hand(p, LH, -0.56 + 0.03 * Math.cos(a2), REST_Y, 0.34 + 0.03 * Math.sin(a2));
      hand(p, RH, 0.56 + 0.03 * Math.cos(a2 + 2), REST_Y, 0.34 + 0.03 * Math.sin(a2 + 2));
      break;
    }
    case B_ARM: {
      const sw = Math.sin((TAU * b) / 4);
      p[HX] = 0.1 * Math.sin((TAU * b) / 8);
      p[HROLL] = -0.06 * Math.sin((TAU * b) / 8);
      p[HY] = -(0.02 + 0.05 * build) * bn;
      p[SP] = 0.08;
      p[HDP] = -0.08 + 0.08 * bn;
      p[LF + 1] = 0.03 * Math.max(0, sinPb);
      knob(p, LH, b, -0.12, 0.26, 0.5 + 0.5 * build);
      hand(p, RH, 0.5 + 0.1 * sw, 1.85 + 0.25 * build, 0.1);
      p[ELB] = 0.8;
      break;
    }
    case B_BOTH: {
      const sw2 = Math.sin((TAU * b) / 4);
      p[HX] = -0.08 * Math.sin((TAU * b) / 8);
      p[HY] = -(0.02 + 0.05 * build) * bn;
      p[SP] = 0.1;
      p[HDP] = -0.12 + 0.08 * bn;
      p[HDR] = -0.06 * sw2;
      hand(p, LH, -0.5 + 0.1 * sw2, 1.9 + 0.25 * build, 0.12);
      knob(p, RH, b, 0.12, 0.26, 0.5 + 0.5 * build);
      p[RF + 1] = 0.03 * Math.max(0, -sinPb);
      p[ELB] = 0.8;
      break;
    }
    case D_PUMP:
      p[HY] = -0.07 * bn;
      p[SP] = 0.2 + 0.05 * bn;
      p[HDP] = 0.24 * bn;
      p[HROLL] = 0.04 * sinPb;
      p[LF + 1] = 0.06 * Math.max(0, sinPb);
      p[RF + 1] = 0.06 * Math.max(0, -sinPb);
      hand(p, RH, 0.45, 1.5 + 0.55 * bn, 0.3 - 0.1 * bn);
      knob(p, LH, b, -0.12, 0.27, 0.5);
      p[ELB] = 0.8;
      break;
    case D_ALT: {
      let pr = 0.5 + 0.5 * Math.cos(PI * b);
      let pl = 0.5 - 0.5 * Math.cos(PI * b);
      pr *= pr;
      pl *= pl;
      p[HY] = -0.07 * bn;
      p[SP] = 0.15;
      p[HDP] = 0.2 * bn;
      p[SYAW] = 0.18 * (pr - pl);
      p[HYAW] = 0.1 * (pr - pl);
      p[LF + 1] = 0.06 * Math.max(0, sinPb);
      p[RF + 1] = 0.06 * Math.max(0, -sinPb);
      hand(p, RH, 0.42, 1.45 + 0.6 * pr, 0.3);
      hand(p, LH, -0.42, 1.45 + 0.6 * pl, 0.3);
      p[ELB] = 0.8;
      break;
    }
    case D_UP: {
      const sw3 = Math.sin((TAU * b) / 4);
      p[HY] = -0.08 * bn;
      p[SP] = 0.05;
      p[HDP] = -0.05 + 0.2 * bn;
      p[HROLL] = 0.05 * sw3;
      p[LF + 1] = 0.05 * Math.max(0, sinPb);
      p[RF + 1] = 0.05 * Math.max(0, -sinPb);
      hand(p, LH, -0.46 - 0.08 * sw3, 2 + 0.1 * bn, 0.15);
      hand(p, RH, 0.46 - 0.08 * sw3, 2 + 0.1 * bn, 0.15);
      p[ELB] = 0.8;
      break;
    }
    case D_WIDE: {
      const sx2 = Math.sin((TAU * b) / 4);
      const vel2 = Math.cos((TAU * b) / 4);
      p[HX] = 0.13 * sx2;
      p[HY] = -0.08 * bn;
      p[HROLL] = -0.05 * sx2;
      p[SP] = 0.18;
      p[HDP] = 0.2 * bn;
      p[LF] = -0.1 + 0.13 * sx2;
      p[RF] = 0.1 + 0.13 * sx2;
      p[LF + 1] = 0.07 * Math.max(0, -vel2);
      p[RF + 1] = 0.07 * Math.max(0, vel2);
      hand(p, LH, -0.5, 1.4 + 0.55 * bn, 0.3);
      hand(p, RH, 0.5, 1.4 + 0.55 * bn, 0.3);
      p[ELB] = 0.9;
      break;
    }
    default:
      /* M_UP: both hands overhead */
      p[HY] = -0.07 * bn;
      p[SP] = 0.03;
      p[HDP] = -0.05 + 0.15 * bn;
      p[LF + 1] = 0.04 * Math.max(0, sinPb);
      p[RF + 1] = 0.04 * Math.max(0, -sinPb);
      hand(p, LH, -0.44, 2.05 + 0.06 * bn, 0.14);
      hand(p, RH, 0.44, 2.05 + 0.06 * bn, 0.14);
      p[ELB] = 0.8;
  }
  return p;
}

function blend(a: Params, b: Params, w: number): void {
  for (let i = 0; i < NP; i++) a[i] += (b[i] - a[i]) * w;
}

/** yaw about y, then pitch about x, then roll about z. */
function rot(out: Matrix4, yaw: number, pitch: number, roll: number): Matrix4 {
  return out.makeRotationY(yaw).multiply(T1.makeRotationX(pitch)).multiply(T2.makeRotationZ(roll));
}
const T1 = new Matrix4();
const T2 = new Matrix4();

export class Dj {
  private boxes: InstancedMesh;
  private head: Mesh;
  private org: Vector3;
  private p: Params = new Float32Array(NP);
  private q: Params = new Float32Array(NP);
  /* scratch */
  private bp = new Matrix4();
  private bs = new Matrix4();
  private bh = new Matrix4();
  private m = new Matrix4();
  private m2 = new Matrix4();
  private v = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(() => new Vector3());
  private size = new Vector3();

  constructor(scene: Scene, lite: Lite, solids: Solids, top: number, rz: number) {
    this.org = new Vector3(0, top, rz);
    const rubber = SURFACES.rubber;
    /* per part: albedo scale, roughness scale (stage_dj.gd): clothes, skin, cap, glossy headphones */
    const cloth = [0.3, 0.8];
    const skin = [0.55, 0.7];
    const cap = [0.22, 0.8];
    const phone = [0.14, 0.2];
    const shoe = [0.12, 0.3];
    const parts = [cloth, cloth, skin, cloth, cloth, cloth, cloth, skin, skin, cap, cap, cap, cap, shoe, shoe, cap, cap, phone, phone, phone, cloth, cloth];
    const box = new BoxGeometry(1, 1, 1);
    const col = new Float32Array(N_INST * 3);
    const mr = new Float32Array(N_INST * 2);
    parts.forEach(([a, r], i) => {
      col.set([rubber.r * a, rubber.g * a, rubber.b * a], i * 3);
      mr.set([clamp(rubber.rough * (0.55 + r), 0.12, 1), 0], i * 2);
    });
    box.setAttribute("iCol", new InstancedBufferAttribute(col, 3));
    box.setAttribute("iMr", new InstancedBufferAttribute(mr, 2));
    const mat = () =>
      new ShaderMaterial({
        ...solidShader,
        defines: { MOVING: "" },
        uniforms: { ...lite, rig: solids.rig, uCol: { value: new Vector3(rubber.r, rubber.g, rubber.b) }, uMr: { value: new Vector2(1, 0) } },
      });
    this.boxes = new InstancedMesh(box, mat(), N_INST);
    this.boxes.instanceMatrix.setUsage(DynamicDrawUsage);
    this.boxes.frustumCulled = false;
    this.head = new Mesh(new SphereGeometry(0.115, 12, 6), mat());
    this.head.matrixAutoUpdate = false;
    this.head.frustumCulled = false;
    scene.add(this.boxes, this.head);
  }

  /* ---------------------------------------------------------------- move selection */

  private secs: Song["sections"] = [];
  private nbars = 64;

  private secIdx(bw: number): number {
    return this.secs.findIndex((s) => bw >= s.from && bw < s.to);
  }
  private nameAt(i: number): string {
    return this.secs.length ? this.secs[posmod(i, this.secs.length)].name : "";
  }
  private list(u: number): number[] {
    const i = this.secIdx(u * 2);
    return LISTS[i >= 0 ? this.secs[i].name : "intro"] ?? LISTS.groove;
  }
  private raw(u: number): number {
    u = posmod(u, Math.floor(this.nbars / 2));
    const list = this.list(u);
    return list[Math.floor(hash01(u * 1.7 + 3.1) * list.length) % list.length];
  }
  private id(u: number): number {
    u = posmod(u, Math.floor(this.nbars / 2));
    const r = this.raw(u);
    if (r !== this.raw(u - 1)) return r;
    const list = this.list(u);
    return list[(list.indexOf(r) + 1) % list.length];
  }

  /** The pose parameters for this moment of the song, into `this.p`. */
  private pose(bt: Beat): Params {
    const beat = bt.beat;
    const u = Math.floor(beat / 8);
    const id = this.id(u);
    let u0 = u;
    for (let back = 0; back < 3 && this.id(u0 - 1) === id; back++) u0--;
    const since = fposmod(beat - u0 * 8, this.nbars * 4);
    const p = move(this.p, id, beat, bt.build);
    const w = smoothstep(0, 1.5, since);
    if (w < 1) {
      /* still easing in from the move before */
      const from = move(this.q, this.id(u0 - 1), beat, bt.build);
      blend(from, p, w);
      p.set(from);
    }
    const bw = fposmod(bt.bar, this.nbars);
    const si = this.secIdx(bw);
    const s = si >= 0 ? this.secs[si] : { name: "intro", from: 0, to: this.nbars };
    let up = 0;
    let jump = 0;
    if (s.name === "break") {
      /* both hands up for the last bar, only into a drop */
      if (this.nameAt(si + 1) === "drop") up = smoothstep(s.to - 1.35, s.to - 1, bw);
    } else if (s.name === "drop") {
      const k = bt.dbar;
      const q = fposmod(k * 4, 16);
      up = Math.max(1 - smoothstep(1.2, 3, q), smoothstep(15.4, 16, q));
      jump = (k < 4 ? 0.3 : 0.12) * Math.sin(PI * clamp(q, 0, 1));
    } else if (this.nameAt(si - 1) === "drop") {
      /* the drop's last phrase ends with both hands up: let them come down over the first beats of what follows */
      up = 1 - smoothstep(0, 3, (bw - s.from) * 4);
    }
    if (up > 0) blend(p, move(this.q, M_UP, beat, bt.build), up);
    p[HY] += jump;
    p[LF + 1] += jump * 0.85;
    p[RF + 1] += jump * 0.85;
    return p;
  }

  /* ---------------------------------------------------------------- rig */

  /** A box of `size` turned by `basis`, centred at `pos`. */
  private bx(i: number, basis: Matrix4, sx: number, sy: number, sz: number, pos: Vector3): void {
    this.m.copy(basis).scale(this.size.set(sx, sy, sz)).setPosition(pos);
    this.boxes.setMatrixAt(i, this.m);
  }

  /** A square member of thickness th from a to b. */
  private limb(i: number, a: Vector3, b: Vector3, th: number): void {
    const z = this.v[9].subVectors(b, a);
    const l = Math.max(z.length(), 0.01);
    z.divideScalar(l);
    const x = this.v[10];
    if (Math.abs(z.y) < 0.97) x.set(z.z, 0, -z.x);
    else x.set(0, -z.z, z.y);
    x.normalize();
    const y = this.v[11].crossVectors(z, x);
    this.m.makeBasis(x, y, z).scale(this.size.set(th, th, l));
    this.m.setPosition((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    this.boxes.setMatrixAt(i, this.m);
  }

  /** Two-bone IK from a toward t: the middle joint into `mid`, the end into `end`. The joint bends toward `pole`. */
  private ik(a: Vector3, t: Vector3, l1: number, l2: number, pole: Vector3, mid: Vector3, end: Vector3): void {
    const d = end.subVectors(t, a);
    const dl = d.length();
    const dist = clamp(dl, Math.abs(l1 - l2) + 0.02, l1 + l2 - 0.01);
    if (dl > 0.001) d.divideScalar(dl);
    else d.set(0, -1, 0);
    const aa = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist);
    const h = Math.sqrt(Math.max(l1 * l1 - aa * aa, 0));
    const pp = mid.copy(pole).addScaledVector(d, -pole.dot(d));
    if (pp.length() > 0.001) pp.normalize();
    else pp.set(0, 1, 0);
    pp.multiplyScalar(h).addScaledVector(d, aa).add(a);
    end.copy(d).multiplyScalar(dist).add(a);
  }

  update(bt: Beat, song: Song): void {
    this.secs = song.sections;
    this.nbars = song.bars;
    const p = this.pose(bt);
    const o = this.org;
    const [hip, waist, chest, neck, head, a, b, c, d] = this.v;
    const bp = rot(this.bp, p[HYAW], 0, p[HROLL]);
    hip.set(o.x + p[HX], o.y + HIP_H + p[HY], o.z + BODY_Z + p[HZ]);
    const bs = this.bs.copy(bp).multiply(rot(this.m2, p[SYAW], p[SP], p[SR]));
    waist.set(0, 0.1, 0).applyMatrix4(bp).add(hip);
    chest.set(0, 0.26, 0).applyMatrix4(bs).add(waist);
    neck.set(0, 0.55, 0).applyMatrix4(bs).add(waist);
    const bh = this.bh.copy(bs).multiply(rot(this.m2, p[HDY], p[HDP], p[HDR]));
    head.set(0, 0.14, 0.01).applyMatrix4(bh).add(neck);
    const at = (basis: Matrix4, from: Vector3, x: number, y: number, z: number) => a.set(x, y, z).applyMatrix4(basis).add(from);
    this.bx(0, bp, 0.34, 0.2, 0.2, hip);
    this.bx(1, bs, 0.38, 0.5, 0.22, chest);
    this.bx(21, bs, 0.46, 0.14, 0.24, at(bs, waist, 0, 0.45, 0));
    this.bx(2, bh, 0.08, 0.1, 0.08, at(bh, neck, 0, 0.03, 0));
    this.head.matrix.copy(bh).scale(this.size.set(1, 0.125 / 0.115, 1)).setPosition(head);
    this.head.matrixWorld.copy(this.head.matrix);
    /* cap and headphones ride the head */
    this.bx(15, bh, 0.25, 0.08, 0.27, at(bh, head, 0, 0.1, -0.01));
    this.bx(16, this.m2.copy(bh).multiply(T1.makeRotationX(0.12)), 0.22, 0.02, 0.15, at(bh, head, 0, 0.095, 0.17));
    this.bx(17, bh, 0.27, 0.025, 0.04, at(bh, head, 0, 0.16, -0.03));
    this.bx(18, bh, 0.025, 0.14, 0.04, at(bh, head, 0.135, 0.09, -0.03));
    this.bx(19, bh, 0.06, 0.13, 0.12, at(bh, head, 0.14, -0.01, -0.01));
    this.bx(20, bh, 0.02, 0.1, 0.1, at(bh, head, 0.115, -0.01, -0.01));
    const still = this.m2.identity();
    /* arms: b the shoulder, c the elbow, d the hand */
    for (let s = 0; s < 2; s++) {
      const sx = s === 0 ? -1 : 1;
      b.set(sx * 0.21, 0.46, 0).applyMatrix4(bs).add(waist);
      const ho = s === 0 ? LH : RH;
      a.set(o.x + p[ho], o.y + p[ho + 1], o.z + p[ho + 2]);
      this.ik(b, a, UARM, FARM, this.v[9].set(sx * p[ELB], -0.5, -0.3), c, d);
      this.limb(3 + s, b, c, 0.095);
      this.limb(5 + s, c, d, 0.08);
      a.subVectors(d, c).normalize().multiplyScalar(0.03).add(d);
      this.bx(7 + s, still, 0.075, 0.05, 0.1, a);
    }
    /* legs: b the hip joint, c the knee, d the ankle */
    for (let s = 0; s < 2; s++) {
      const sx = s === 0 ? -1 : 1;
      const fo = s === 0 ? LF : RF;
      b.set(sx * 0.1, -0.06, 0).applyMatrix4(bp).add(hip);
      a.set(o.x + sx * 0.19 + p[fo], o.y + 0.07 + p[fo + 1], o.z + BODY_Z + p[fo + 2]);
      this.ik(b, a, THIGH, SHIN, this.v[9].set(sx * 0.15, 0, 1), c, d);
      this.limb(9 + s, b, c, 0.13);
      this.limb(11 + s, c, d, 0.11);
      this.bx(13 + s, still, 0.11, 0.07, 0.27, a.set(d.x, d.y - 0.02, d.z + 0.07));
    }
    this.boxes.instanceMatrix.needsUpdate = true;
  }
}
