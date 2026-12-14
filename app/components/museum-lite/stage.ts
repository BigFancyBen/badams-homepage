import {
  DoubleSide,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  Vector2,
  type Scene,
} from "three";
import { fposmod, lerp, smoothstep, type Beat } from "./beat";
import { hash01, type Fixtures } from "./fixtures";
import { SURFACES, type Solids } from "./solids";
import { clipLen, DECK_H, HALF_W, ST_Z0, ST_Z1, type Plan } from "./hallPlan";
import { pxShader, screenShader } from "./shaders";
import { reds } from "./show";

/**
 * The festival stage at the far end, simplified from museum/scripts/stage.gd: the deck and steps,
 * the LED screen, three truss rows of movers with strobe bars and blinder banks, the flank walls
 * of stacked fixtures, the front towers and the lighting arch, the DJ riser and its booth panel.
 * Left out: the DJ, the mirror ball, the fascia sign, handrails, wedges and flight cases. The show
 * logic (which fixture does what on which beat) is ported whole.
 */

const SCR_Y = 5.3;
const SCR_Z = -122.94;
const SCR_HW = 5.8;
const SCR_HH = 3.2;
const ROW_Z = [-109.6, -113.6, -117.6];
const ROW_Y = [8.25, 7.05, 5.95];
const MOV_X = [-4.75, -2.85, -0.95, 0.95, 2.85, 4.75];
const GAP_X = [-5.7, -3.8, -1.9, 0, 1.9, 3.8, 5.7];
const ARCH_R = 6.2;
const ARCH_Y = 2.4;
const ARCH_Z = -105.5;
const FLANK_Z = -121.7;
const TAU = Math.PI * 2;
const MAX_PX = 900;

interface Mover {
  x: number;
  y: number;
  z: number;
  row: number;
  u: number;
  grp: number;
  flank: boolean;
}
interface Unit {
  x: number;
  y: number;
  z: number;
  grp: number;
}
/** One LED cell: its instance, and for a pixel strip its phase and pattern. */
interface Cell {
  i: number;
  unit: number;
  ph: number;
  kind: number;
  grp: number;
}

export class Stage {
  private movers: Mover[] = [];
  private strobeUnits: Unit[] = [];
  private blinderUnits: Unit[] = [];
  private strobeCells: Cell[] = [];
  private blinderCells: Cell[] = [];
  private pixels: Cell[] = [];
  private px: InstancedMesh;
  private pxCol: Float32Array;
  private pxAttr: InstancedBufferAttribute;
  private pxN = 0;
  private screens: ShaderMaterial[] = [];
  private zCap = 0;
  private gw = new Float32Array(4);
  private c = new Float32Array(3);
  private mobile: boolean;
  /** The show level this frame, 0..1 (the mirror ball and the DJ booth follow it). */
  level = 0;
  /** Where the DJ stands: the top of the riser, and the booth's z. */
  readonly djTop = DECK_H + 0.94;
  readonly djZ = -116;

  constructor(
    scene: Scene,
    private solids: Solids,
    mobile: boolean,
  ) {
    this.mobile = mobile;
    const quad = new PlaneGeometry(1, 1);
    this.pxCol = new Float32Array(MAX_PX * 4);
    this.pxAttr = new InstancedBufferAttribute(this.pxCol, 4);
    this.pxAttr.setUsage(DynamicDrawUsage);
    quad.setAttribute("iColor", this.pxAttr);
    this.px = new InstancedMesh(quad, new ShaderMaterial({ ...pxShader, side: DoubleSide }), MAX_PX);
    this.px.frustumCulled = false;
    scene.add(this.px);
    this.build(scene, solids);
    this.px.count = this.pxN;
    this.px.instanceMatrix.needsUpdate = true;
  }

  /** Add an LED cell facing down the hall (+z), `w` by `h`, optionally rolled about z. */
  private cell(x: number, y: number, z: number, w: number, h: number, roll = 0): number {
    const i = this.pxN++;
    const c = Math.cos(roll);
    const s = Math.sin(roll);
    this.px.setMatrixAt(i, new Matrix4().set(c * w, -s * h, 0, x, s * w, c * h, 0, y, 0, 0, 1, z, 0, 0, 0, 1));
    return i;
  }
  private pixel(x: number, y: number, z: number, w: number, h: number, ph: number, kind: number, grp: number, roll = 0): void {
    this.pixels.push({ i: this.cell(x, y, z, w, h, roll), unit: 0, ph, kind, grp });
  }

  private screen(scene: Scene, w: number, h: number, x: number, y: number, z: number, rx: number, ry: number): void {
    const mat = new ShaderMaterial({
      ...screenShader,
      uniforms: {
        res: { value: new Vector2(rx, ry) },
        beat: { value: 0 },
        bar: { value: 0 },
        energy: { value: 0.3 },
        kick: { value: 0 },
        down: { value: 0 },
        build: { value: 0 },
        mode: { value: 2 },
        blk: { value: 1 },
      },
    });
    const m = new Mesh(new PlaneGeometry(w, h), mat);
    m.position.set(x, y, z);
    scene.add(m);
    this.screens.push(mat);
  }

  private build(scene: Scene, solids: Solids): void {
    const S = SURFACES;
    const hw = HALF_W;
    const dh = DECK_H;
    const z0 = ST_Z0;
    /* deck, lip, steps at the two ends */
    solids.box(hw * 2, dh, z0 - ST_Z1, 0, dh / 2, (z0 + ST_Z1) / 2, S.deck);
    solids.box(hw * 2, 0.07, 0.14, 0, dh - 0.02, z0 + 0.07, S.rubber);
    for (const sx of [-1, 1]) {
      for (let j = 0; j < 4; j++) {
        const top = 0.3 * (j + 1);
        solids.box(2.2, top, 0.4, sx * 5.3, top / 2, z0 + 0.4 * (4 - j) - 0.2, S.rubber);
      }
    }
    for (let k = 0; k < 28; k++) {
      const x = -6.75 + 0.5 * k;
      this.pixel(x, dh - 0.02, z0 + 0.145, 0.46, 0.05, k * 0.35, 2, 0);
      this.pixel(x, 0.05, z0 + 0.1, 0.46, 0.05, k * 0.35 + 1, 2, 0);
    }
    /* screen, its frame and the plinth it stands on */
    this.screen(scene, SCR_HW * 2, SCR_HH * 2, 0, SCR_Y, SCR_Z, 96, 52);
    for (const s of [-1, 1]) {
      solids.box(SCR_HW * 2 + 0.7, 0.35, 0.3, 0, SCR_Y + s * (SCR_HH + 0.17), SCR_Z + 0.12, S.rubber);
      solids.box(0.35, SCR_HH * 2, 0.3, s * (SCR_HW + 0.17), SCR_Y, SCR_Z + 0.12, S.rubber);
    }
    const ph = SCR_Y - SCR_HH - 0.35 - dh;
    solids.box(hw * 2, ph, 0.5, 0, dh + ph / 2, ST_Z1 + 0.25, S.rubber);

    /* the three layered truss rows */
    for (let r = 0; r < 3; r++) {
      const y = ROW_Y[r];
      const z = ROW_Z[r];
      solids.truss(-6.6, y, z, 6.6, y, z, 0.25, S.steel);
      MOV_X.forEach((x, k) => {
        solids.box(0.3, 0.1, 0.3, x, y - 0.3, z, S.steel);
        this.movers.push({ x, y: y - 0.7, z, row: r, u: k / 2.5 - 1, grp: r, flank: false });
      });
      for (let k = 0; k < 26; k++) this.pixel(-6.25 + 0.5 * k, y, z + 0.275, 0.42, 0.06, k * 0.45 + r * 2, 0, r);
      for (const gx of GAP_X) {
        const by = y - 0.37;
        if (r === 1) {
          if (Math.abs(gx) > 4) continue;
          solids.box(0.62, 0.62, 0.22, gx, y - 0.59, z + 0.18, S.steel);
          const unit = this.blinderUnits.push({ x: gx, y: y - 0.6, z: z + 0.3, grp: 1 }) - 1;
          for (const cx of [-1, 1]) {
            for (const cy of [-1, 1]) {
              this.blinderCells.push({ i: this.cell(gx + cx * 0.14, y - 0.59 + cy * 0.14, z + 0.3, 0.23, 0.23), unit, ph: 0, kind: 0, grp: 1 });
            }
          }
        } else {
          if (r === 0 && Math.abs(Math.abs(gx) - 3.8) < 0.1) continue;
          solids.box(1.24, 0.18, 0.16, gx, by, z + 0.2, S.steel);
          const unit = this.strobeUnits.push({ x: gx, y: by, z: z + 0.3, grp: r }) - 1;
          for (let k = 0; k < 6; k++) {
            this.strobeCells.push({ i: this.cell(gx - 0.5 + 0.2 * k, by, z + 0.285, 0.17, 0.12), unit, ph: k, kind: 0, grp: r });
          }
        }
      }
    }

    /* flank walls: stacked fixtures either side of the screen */
    for (const sx of [-1, 1]) {
      for (let sp = 0; sp < 2; sp++) {
        const x = sx * (6.45 - 1.05 * sp);
        solids.truss(x, dh, FLANK_Z, x, 8.85, FLANK_Z, 0.25, S.steel);
        for (let i = 0; i < 10; i++) {
          const y = 1.95 + 0.74 * i;
          const typ = (i + sp * 2) % 4;
          const fz = FLANK_Z + 0.34;
          if (typ === 0) {
            solids.box(0.3, 0.1, 0.3, x, y + 0.3, FLANK_Z + 0.5, S.steel);
            this.movers.push({ x, y, z: FLANK_Z + 0.78, row: 1, u: -sx * 0.9, grp: 3, flank: true });
          } else if (typ === 1) {
            solids.box(0.96, 0.1, 0.1, x, y, fz + 0.05, S.steel);
            for (let k = 0; k < 7; k++) this.pixel(x - 0.42 + 0.14 * k, y, fz + 0.108, 0.12, 0.07, k * 0.55 + i, 5, 3);
          } else if (typ === 2) {
            solids.box(0.98, 0.22, 0.16, x, y, fz + 0.08, S.steel);
            const unit = this.strobeUnits.push({ x, y, z: fz + 0.2, grp: 3 }) - 1;
            for (let k = 0; k < 4; k++) {
              this.strobeCells.push({ i: this.cell(x - 0.36 + 0.24 * k, y, fz + 0.165, 0.2, 0.16), unit, ph: k, kind: 0, grp: 3 });
            }
          } else {
            solids.box(0.8, 0.34, 0.18, x, y, fz + 0.09, S.steel);
            const unit = this.blinderUnits.push({ x, y, z: fz + 0.2, grp: 3 }) - 1;
            for (const cx of [-1, 1]) {
              this.blinderCells.push({ i: this.cell(x + cx * 0.19, y, fz + 0.185, 0.3, 0.28), unit, ph: 0, kind: 0, grp: 3 });
            }
          }
        }
      }
    }

    /* front towers with line arrays and sub stacks */
    for (const sx of [-1, 1]) {
      const tx = sx * 6.3;
      const tz = -107.6;
      solids.truss(tx, dh, tz, tx, 8.55, tz, 0.25, S.steel);
      solids.box(0.8, 0.1, 0.8, tx, dh + 0.05, tz, S.steel);
      for (let k = 0; k < 22; k++) this.pixel(tx, 1.7 + 0.31 * k, tz + 0.27, 0.1, 0.22, k * 0.4, 0, 1);
      const ax = sx * 5.35;
      solids.box(0.9, 0.12, 0.6, ax, 8.1, tz, S.steel);
      for (let k = 0; k < 9; k++) solids.box(0.86, 0.34, 0.55, ax, 7.85 - 0.375 * k, tz + 0.05, S.rubber, 0.035 * k + 0.02);
      for (let k = 0; k < 3; k++) solids.box(1.2, 0.75, 0.85, sx * 5.1, dh + 0.375 + 0.75 * k, -106.2, S.rubber);
    }

    /* the lighting arch over the steps, a pixel strip down its face */
    const nArch = 24;
    for (let k = 0; k < nArch; k++) {
      const a1 = (Math.PI * k) / nArch;
      const a2 = (Math.PI * (k + 1)) / nArch;
      const x1 = ARCH_R * Math.cos(a1);
      const y1 = ARCH_Y + ARCH_R * Math.sin(a1);
      const x2 = ARCH_R * Math.cos(a2);
      const y2 = ARCH_Y + ARCH_R * Math.sin(a2);
      const seg = Math.hypot(x2 - x1, y2 - y1);
      const roll = Math.atan2(y2 - y1, x2 - x1);
      solids.box(seg * 1.04, 0.36, 0.36, (x1 + x2) / 2, (y1 + y2) / 2, ARCH_Z, S.steel, 0, 0, roll);
      this.pixel((x1 + x2) / 2, (y1 + y2) / 2, ARCH_Z + 0.215, seg * 0.8, 0.09, k * 0.55, 1, 0, roll);
    }
    for (const sx of [-1, 1]) {
      solids.truss(sx * ARCH_R, 0.05, ARCH_Z, sx * ARCH_R, ARCH_Y, ARCH_Z, 0.18, S.steel);
      for (let k = 0; k < 5; k++) this.pixel(sx * ARCH_R, 0.35 + 0.42 * k, ARCH_Z + 0.215, 0.09, 0.34, k * 0.55 + 3, 1, 0);
    }

    /* the DJ riser and booth, with its LED panel */
    const rz = -116;
    solids.box(6.4, 0.9, 3.2, 0, dh + 0.45, rz, S.rubber);
    solids.box(6.5, 0.06, 3.3, 0, dh + 0.91, rz, S.rubber);
    const top = dh + 0.94;
    solids.box(4.6, 0.83, 0.9, 0, top + 0.415, rz + 0.35, S.rubber);
    solids.box(4.8, 0.07, 1.1, 0, top + 0.87, rz + 0.35, S.steel);
    this.screen(scene, 4.2, 0.62, 0, top + 0.41, rz + 0.35 + 0.451, 64, 12);
    /* the steps up to the riser, and the two players and the mixer on the booth */
    for (let j = 0; j < 2; j++) solids.box(2.4, 0.3 * (j + 1), 0.4, 0, dh + 0.15 * (j + 1), rz + 1.8 + 0.4 * (1 - j), S.rubber);
    for (const sx of [-1, 1]) solids.box(0.44, 0.1, 0.52, sx * 0.62, top + 0.96, rz + 0.35, S.steel);
    solids.box(0.36, 0.1, 0.46, 0, top + 0.96, rz + 0.35, S.steel);
  }

  /** Another material that shows the LED wall (the mirror ball reflects it): it gets the wall's beat uniforms each frame. */
  addScreen(mat: ShaderMaterial): void {
    this.screens.push(mat);
  }

  private setPx(i: number, r: number, g: number, b: number): void {
    const k = i * 4;
    this.pxCol[k] = r;
    this.pxCol[k + 1] = g;
    this.pxCol[k + 2] = b;
  }

  /**
   * The stage show for this frame. The camera's position shortens the beams as it nears the stage
   * and fades one aimed straight at the lens; `focus` is the exhibit in view, or -1 (beams stop
   * short of it, so none crosses its pictures).
   */
  update(bt: Beat, fx: Fixtures, camX: number, camY: number, camZ: number, plan: Plan, focus: number): void {
    const { beat, e, kp, black } = bt;
    const bar = bt.dbar;
    const ramp = bt.build;
    const isDrop = bt.isDrop;
    let mode = 2;
    if (isDrop) mode = 4;
    else if (bt.sec === "break") mode = ramp > 0 ? 3 : 0;
    else if (bt.sec === "intro" || bt.sec === "outro") mode = 1;
    /* how awake the rig is: asleep early in the break, then waking through the build */
    let wake: number;
    if (isDrop) wake = 1;
    else if (bt.sec === "break") wake = 0.08 + 0.92 * smoothstep(0, 1, ramp);
    else wake = Math.min(Math.max(0.3 + 0.75 * e, 0), 1);
    wake *= black;
    const lvl = wake * (0.4 + 0.6 * e);
    this.level = lvl;
    this.solids.rig.value = lvl * (0.7 + 0.3 * kp);
    const gw = this.gw;
    gw[0] = smoothstep(0, 0.12, wake);
    gw[1] = smoothstep(0.2, 0.42, wake);
    gw[2] = smoothstep(0.42, 0.66, wake);
    gw[3] = smoothstep(0.62, 0.88, wake);
    for (const s of this.screens) {
      const u = s.uniforms;
      u.beat.value = beat;
      u.bar.value = bar;
      u.energy.value = e;
      u.kick.value = kp;
      u.down.value = bt.down;
      u.build.value = ramp;
      u.mode.value = mode;
      u.blk.value = black;
    }

    /* strobe level: accelerating through the build, walls on the drop */
    let sb = 0;
    let pat = 0;
    const gate = fposmod(beat * 4, 1) < 0.45;
    if (isDrop) {
      const bar8 = Math.floor(bar) % 8;
      pat = Math.floor(beat * 2);
      if (bar8 === 7) sb = gate ? 1 : 0;
      else if (bar8 % 2 === 1 && fposmod(bar, 1) > 0.75) sb = gate ? 1 : 0;
      else sb = bt.down * 0.9;
    } else if (ramp > 0.15) {
      const phase = 16 * ramp + 64 * ramp * ramp * ramp;
      sb = (fposmod(phase, 1) < 0.3 ? 0.35 + 0.65 * ramp : 0) * black;
    } else if (e > 0.5) {
      sb = kp * 0.08;
    }

    let zEnd = lerp(-102, 0, smoothstep(-100, -70, camZ));
    let cap = 0;
    if (focus >= 0) cap = Math.max(plan.bays[focus].z - plan.bays[focus].w * 0.5 - 9, -102);
    this.zCap = bt.dt <= 0 ? cap : lerp(this.zCap, cap, 1 - Math.exp(-bt.dt * 2.5));
    zEnd = Math.min(zEnd, this.zCap);

    /* movers */
    const c = this.c;
    const barI = Math.floor(bar);
    for (let i = 0; i < this.movers.length; i++) {
      const m = this.movers[i];
      const { row, u } = m;
      let yaw: number;
      let pitch: number;
      if (isDrop) {
        const fig = barI % 4;
        if (fig === 0) {
          yaw = u * (0.2 + 0.6 * (0.5 + 0.5 * Math.sin(beat * Math.PI * 0.5)));
          pitch = -0.04 + 0.1 * row + 0.08 * Math.sin(beat * Math.PI);
        } else if (fig === 1) {
          const ph2 = beat * 2 - i * 0.5;
          yaw = Math.sin(ph2 * 0.5) * 0.6;
          pitch = -0.08 + 0.25 * Math.abs(Math.sin(ph2 * 0.5 + row));
        } else if (fig === 2) {
          yaw = -u * 0.7 * Math.sin(beat * Math.PI * 0.5);
          pitch = 0.04 * row - 0.06 + 0.12 * Math.sin(beat * Math.PI + i);
        } else {
          const st = Math.floor(beat * 2);
          const f = smoothstep(0, 0.35, fposmod(beat * 2, 1));
          const ya = (hash01(st + i * 3.1) * 2 - 1) * 0.8;
          const yb = (hash01(st - 1 + i * 3.1) * 2 - 1) * 0.8;
          const pa = (hash01(st * 1.3 + i * 5.7) * 2 - 0.6) * 0.3;
          const pb = (hash01((st - 1) * 1.3 + i * 5.7) * 2 - 0.6) * 0.3;
          yaw = lerp(yb, ya, f);
          pitch = lerp(pb, pa, f);
        }
        if (barI % 8 === 7) {
          yaw = u * 0.15;
          pitch = -0.02 + 0.05 * row;
        }
      } else if (ramp > 0.01) {
        yaw = u * 0.6 * (1 - ramp) + 0.2 * Math.sin(beat * (1 + 6 * ramp) * Math.PI * 0.5 + i);
        pitch = 0.2 * ramp * row - 0.05;
      } else if (e > 0.5) {
        yaw = u * 0.35 + 0.2 * Math.sin((beat * TAU) / 8 + i * 0.5);
        pitch = -0.02 + 0.1 * Math.sin((beat * TAU) / 16 + row);
      } else {
        yaw = u * 0.25 + 0.25 * Math.sin((beat * TAU) / 32 + (i % 7) * 0.4);
        pitch = 0.05 + 0.12 * Math.sin((beat * TAU) / 32 + row * 1.3);
      }
      if (m.flank) yaw *= 0.8;
      const dx = Math.sin(yaw) * Math.cos(pitch);
      const dy = Math.sin(pitch);
      const dz = Math.cos(yaw) * Math.cos(pitch);
      reds(i * 0.17 + beat / 16, c);
      const lv = lvl * gw[m.grp] * (0.75 + 0.5 * kp);
      fx.head(m.x, m.y, m.z, dx, dy, dz, 0, 0, 0);
      if (lv < 0.02) continue;
      if (!(this.mobile && m.flank)) {
        let l = clipLen(m.x, m.y, dx, dy, 38);
        if (dz > 0.01) l = Math.min(l, (zEnd - m.z) / dz);
        const r = l * (i % 2 === 0 ? 0.022 : 0.04);
        /* a beam aimed at the lens fades out: seen end-on it is a big flat translucent wedge */
        const tx = camX - m.x;
        const ty = camY - m.y;
        const tz = camZ - m.z;
        const toward = (dx * tx + dy * ty + dz * tz) / Math.hypot(tx, ty, tz);
        const s = lv * 0.3 * (1 - 0.9 * smoothstep(0.8, 0.97, toward));
        fx.cone(m.x, m.y, m.z, dx, dy, dz, l, r, c[0] * s, c[1] * s, c[2] * s);
        if (m.y + dy * l < 0.4) fx.glowFloor(m.x + dx * l, m.y + dy * l, m.z + dz * l, r * 3, c[0] * lv * 0.7, c[1] * lv * 0.7, c[2] * lv * 0.7);
      }
      fx.glowBB(m.x + dx * 0.3, m.y + dy * 0.3, m.z + dz * 0.3, 0.8 + 0.7 * lv, c[0] * lv, c[1] * lv, c[2] * lv);
    }

    /* strobes, blinders, pixel strips */
    const sbv = sb * black;
    for (const cell of this.strobeCells) {
      const g = gw[cell.grp];
      const on = (cell.unit + pat) % 3 !== 0 ? 1 : 0.35;
      const f = sbv * on * (0.75 + 0.25 * hash01(cell.ph + cell.unit * 1.7)) * g * 3.2;
      const idle = 0.12 * lvl * g;
      this.setPx(cell.i, f + idle, 0.72 * f + 0.05 * idle, 0.66 * f + 0.03 * idle);
    }
    this.strobeUnits.forEach((u, k) => {
      const s = sbv * ((k + pat) % 3 !== 0 ? 1 : 0.35) * gw[u.grp];
      fx.glowBB(u.x, u.y, u.z + 0.1, 1.3, s, 0.65 * s, 0.6 * s);
    });
    const blv = isDrop ? sbv : sbv * 0.6;
    for (const cell of this.blinderCells) {
      const g = gw[cell.grp];
      const f = blv * g * 3;
      const idle = 0.1 * lvl * g;
      this.setPx(cell.i, f + idle, 0.55 * f + 0.1 * idle, 0.45 * f + 0.05 * idle);
    }
    for (const u of this.blinderUnits) {
      const s = blv * gw[u.grp] * 0.9;
      fx.glowBB(u.x, u.y, u.z + 0.2, 3, s, 0.4 * s, 0.34 * s);
    }
    for (const p of this.pixels) {
      const ph = p.ph;
      let v: number;
      switch (p.kind) {
        case 0:
          v = 0.12 + 0.88 * Math.pow(0.5 + 0.5 * Math.sin(beat * (isDrop ? TAU / 2 : TAU / 8) - ph), 3);
          break;
        case 1:
          v = 0.15 + 0.85 * Math.pow(0.5 + 0.5 * Math.sin(beat * (isDrop ? TAU / 4 : TAU / 16) - ph), 4);
          break;
        case 2:
          v = 0.15 + 0.5 * kp + 0.6 * Math.pow(0.5 + 0.5 * Math.sin((beat * TAU) / 4 - ph), 6);
          break;
        default:
          v = 0.1 + 0.9 * Math.pow(0.5 + 0.5 * Math.sin(beat * (isDrop ? TAU : TAU / 4) - ph), 4);
      }
      v = v * (0.25 + 0.75 * e) * black * gw[p.grp];
      reds(ph * 0.1 + beat / 8, c);
      const hot = v > 0.85 ? (v - 0.85) * 4 : 0;
      this.setPx(p.i, c[0] * v * 2 + 0.6 * hot, c[1] * v * 2 + 0.3 * hot, c[2] * v * 2 + 0.25 * hot);
    }
    this.pxAttr.needsUpdate = true;

    /* deck wash, screen halo, spill on the side walls */
    const down = 0.6 + 0.4 * bt.down;
    fx.glowFloor(0, DECK_H, -112, 14, lvl * 0.3, 0.06 * lvl * 0.3, 0.04 * lvl * 0.3);
    fx.glowFloor(0, DECK_H, -119, 12, lvl * 0.45 * down, 0.06 * lvl * 0.45 * down, 0.04 * lvl * 0.45 * down);
    const halo = 0.14 * lvl * (0.6 + 0.4 * e);
    fx.glowBB(0, SCR_Y, SCR_Z + 1.5, 20, halo, 0.06 * halo, 0.04 * halo);
    fx.glowFloor(0, 0.9, -103, 9, lvl * 0.2, 0.06 * lvl * 0.2, 0.04 * lvl * 0.2);
    for (const side of [-1, 1]) fx.glowWall(side * 6.97, 4.5, -113, side, 16, 8, lvl * 0.28, 0.06 * lvl * 0.28, 0.04 * lvl * 0.28);

    /* lasers fan out down the hall on the drop */
    if (isDrop && gw[2] >= 0.1) {
      const nl = this.mobile ? 7 : 9;
      for (const sx of [-5.4, 0, 5.4]) {
        const oy = ARCH_Y + Math.sqrt(Math.max(ARCH_R * ARCH_R - sx * sx, 0)) - 0.4;
        const oz = ARCH_Z - 0.3;
        for (let k = 0; k < nl; k++) {
          const yaw = (k - (nl - 1) * 0.5) * 0.1 * (0.5 + 0.5 * Math.sin(beat * Math.PI * 0.5)) + Math.sin((beat * TAU) / 8 + sx) * 0.3;
          const pitch = -0.08 + 0.08 * Math.sin((beat * TAU) / 4 + k);
          const dx = Math.sin(yaw) * Math.cos(pitch);
          const dy = Math.sin(pitch);
          const dz = Math.cos(yaw) * Math.cos(pitch);
          let l = clipLen(sx, oy, dx, dy, 50);
          if (dz > 0.01) l = Math.min(l, (zEnd - oz) / dz);
          reds(k / 9 + beat / 32, c);
          fx.stick(sx, oy, oz, dx, dy, dz, l, 0.05, c[0] * 0.95, c[1] * 0.95, c[2] * 0.95);
        }
      }
    }
  }
}
