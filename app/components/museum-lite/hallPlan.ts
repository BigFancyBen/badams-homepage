import { clamp, lerp } from "./beat";

/**
 * Where everything in the hall sits: a port of museum/scripts/layout.gd (the hall's dimensions, the
 * gallery wall plan, the camera poses, the walk blockers). Same axes as the Godot scene: y up, the
 * stage toward -z, the gallery wall at +x, metres. Angles are degrees; forward is (-sin yaw, -cos yaw).
 *
 * Every exhibit hangs on the +x wall, exhibit 0 nearest the stage and each next one further toward
 * the entrance, so going from one to the next is a slide along that wall with the camera square on.
 */

export const HALF_W = 7;
export const WALL_H = 9;
export const HALL_Z0 = 12;
export const HALL_Z1 = -124;
export const ST_Z0 = -104;
export const ST_Z1 = -123;
export const DECK_H = 1.2;
export const BALL_Z = -111;
export const BALL_Y = 5.2;
export const MQ_Z = -0.4;
export const TRUSS_Y = 8.2;
export const PIC_X = 6.92;
export const WALL_X = 6.95;
/** The run of gallery wall the exhibits are spread along. */
export const RUN_Z0 = -101;
const RUN_Z1 = -5.5;
const BOX_W = 6.2;
const BOX_H = 4.3;
export const ART_CY = 3.47;
/** From a picture's edge to its frame's outer edge, and between two neighbouring frames. */
const FRAME_B = 0.29;
const FRAME_GAP = 0.32;
const GAP_MIN = 2.2;
const GAP_MAX = 4.5;
const GALLERY_FOV = 50;
const FIT_W = 1.2;
const FIT_H = 1.34;
const D_MIN = 4.2;
const D_MAX = 12;
export const EYE_H = 1.65;
export const PLAYER_R = 0.3;
const START_PITCH = 3;
/** The marquee's ink is centred here, facing +z. */
const SIGN_Y = 6.7;
const SIGN_Z = -0.76;
const SIGN_HALF_W = 5.9;
const MAX_V_FOV = 112;
const PORTRAIT_H_FOV = 76;
const RAD = Math.PI / 180;

export interface Pic {
  /** Centre from the box's centre: along the wall (toward the entrance), up. */
  cx: number;
  cy: number;
  w: number;
  h: number;
}
interface Group {
  ok: boolean;
  w: number;
  h: number;
  pics: Pic[];
}
export interface Bay {
  /** Centre along the wall. */
  z: number;
  /** The box its frames take up: along the wall, up. */
  w: number;
  h: number;
  pics: Pic[];
}
export interface Plan {
  bays: Bay[];
  /** z of the column in each gap between exhibits. */
  columns: number[];
  /** The gap between neighbouring exhibits. */
  gap: number;
}

/** One arrangement with the lead picture `s` metres tall (layout.gd `_arrangement`). */
function arrangement(kind: "single" | "top" | "side", a: number[], s: number): Group {
  const b = FRAME_B;
  const gap = FRAME_GAP;
  const lw = a[0] * s;
  const low = lw + 2 * b;
  const loh = s + 2 * b;
  if (kind === "single") return { ok: true, w: low, h: loh, pics: [{ cx: 0, cy: 0, w: lw, h: s }] };
  const rest = a.slice(1);
  const k = rest.length;
  const sum = rest.reduce((x, y) => x + y, 0);
  const pics: Pic[] = [];
  if (kind === "top") {
    const hr = clamp((low - k * 2 * b - (k - 1) * gap) / sum, 0.35 * s, 0.5 * s);
    const rowW = sum * hr + k * 2 * b + (k - 1) * gap;
    const rowH = hr + 2 * b;
    const w = Math.max(low, rowW);
    const h = loh + gap + rowH;
    pics.push({ cx: 0, cy: h / 2 - loh / 2, w: lw, h: s });
    let x = -rowW / 2;
    for (const r of rest) {
      const pw = r * hr;
      pics.push({ cx: x + b + pw / 2, cy: -h / 2 + rowH / 2, w: pw, h: hr });
      x += pw + 2 * b + gap;
    }
    return { ok: true, w, h, pics };
  }
  let sh = k === 1 ? 0.62 * s : (loh - (k - 1) * gap) / k - 2 * b;
  const ok = sh >= 0.25;
  sh = Math.max(sh, 0.05);
  const colO = Math.max(...rest.map((r) => r * sh)) + 2 * b;
  const stackH = k * (sh + 2 * b) + (k - 1) * gap;
  const w = low + gap + colO;
  const h = Math.max(loh, stackH);
  pics.push({ cx: -w / 2 + low / 2, cy: 0, w: lw, h: s });
  let y = stackH / 2;
  for (const r of rest) {
    pics.push({ cx: w / 2 - colO / 2, cy: y - (sh + 2 * b) / 2, w: r * sh, h: sh });
    y -= sh + 2 * b + gap;
  }
  return { ok, w, h, pics };
}

/** The arrangement nearest square at the largest size that fits the box (layout.gd `arrange`). */
function arrange(aspects: number[], boxW: number, boxH: number): Group {
  const kinds: ("single" | "top" | "side")[] = aspects.length > 1 ? ["top", "side"] : ["single"];
  let best: Group | null = null;
  let bestScore = Infinity;
  for (const kind of kinds) {
    let lo = 0.05;
    let hi = 8;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      const g = arrangement(kind, aspects, mid);
      if (g.w <= boxW + 1e-4 && g.h <= boxH + 1e-4) lo = mid;
      else hi = mid;
    }
    const g = arrangement(kind, aspects, lo);
    if (!g.ok) continue;
    const score = Math.abs(Math.log(g.w / g.h));
    if (score < bestScore) {
      bestScore = score;
      best = g;
    }
  }
  return best ?? arrange([aspects[0]], boxW, boxH);
}

/**
 * The wall plan (layout.gd `plan`): each exhibit's pictures arranged to suit their shapes, the
 * exhibits spread along the wall with equal gaps and a column in each gap. `aspects`: each
 * picture's width / height, at most three an exhibit.
 */
export function planWall(aspects: number[][]): Plan {
  const run = RUN_Z1 - RUN_Z0;
  const list = aspects.map((a) => (a.length ? a.slice(0, 3) : [16 / 9]));
  let groups: Group[] = [];
  let gap = GAP_MAX;
  /* more exhibits than the wall holds at GAP_MIN: shrink every box a little until they fit */
  for (let k = 1; ; k -= 0.04) {
    groups = list.map((a) => arrange(a, BOX_W * k, BOX_H * k));
    const total = groups.reduce((s, g) => s + g.w, 0);
    gap = (run - total) / Math.max(list.length - 1, 1);
    if (gap >= GAP_MIN || k <= 0.5) break;
  }
  gap = clamp(gap, GAP_MIN, GAP_MAX);
  const used = groups.reduce((s, g) => s + g.w + gap, -gap);
  let z = RUN_Z0 + Math.max(run - used, 0) * 0.5;
  const bays: Bay[] = [];
  const columns: number[] = [];
  groups.forEach((g, b) => {
    bays.push({ z: z + g.w / 2, w: g.w, h: g.h, pics: g.pics });
    z += g.w + gap;
    if (b < groups.length - 1) columns.push(z - gap / 2);
  });
  return { bays, columns, gap };
}

/** The exhibit whose stretch of wall (its box and half the gap either side) holds z, or -1. */
export function bayAt(plan: Plan, z: number): number {
  for (let b = 0; b < plan.bays.length; b++) {
    if (Math.abs(z - plan.bays[b].z) <= plan.bays[b].w / 2 + plan.gap / 2) return b;
  }
  return -1;
}

/** A camera pose; angles in degrees. */
export interface Pose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  fov: number;
}

export const pose = (x: number, y: number, z: number, yaw: number, pitch: number, fov: number): Pose => ({ x, y, z, yaw, pitch, fov });

export function copyPose(to: Pose, from: Pose): Pose {
  to.x = from.x;
  to.y = from.y;
  to.z = from.z;
  to.yaw = from.yaw;
  to.pitch = from.pitch;
  to.fov = from.fov;
  return to;
}

export function mixPose(out: Pose, a: Pose, b: Pose, f: number): Pose {
  out.x = lerp(a.x, b.x, f);
  out.y = lerp(a.y, b.y, f);
  out.z = lerp(a.z, b.z, f);
  out.yaw = lerp(a.yaw, b.yaw, f);
  out.pitch = lerp(a.pitch, b.pitch, f);
  out.fov = lerp(a.fov, b.fov, f);
  return out;
}

/**
 * The vertical lens to use at this aspect for one authored as `vLand` degrees in landscape
 * (layout.gd `portrait_fov`): narrower screens widen it so the horizontal view stays useful.
 */
export function portraitFov(vLand: number, aspect: number): number {
  if (aspect >= 1) return vLand;
  let k = Math.tan(PORTRAIT_H_FOV * 0.5 * RAD) / Math.tan(30 * RAD);
  k = lerp(k, 1, clamp((aspect - 0.6) / 0.4, 0, 1));
  return Math.min((2 * Math.atan((Math.tan(vLand * 0.5 * RAD) * k) / aspect)) / RAD, MAX_V_FOV);
}

/** The lens just inside the entrance (layout.gd `pose(0)`). */
function entranceFov(aspect: number): number {
  if (aspect >= 1.4) return 60;
  return clamp((2 * Math.atan(Math.tan(36 * RAD) / aspect)) / RAD, 60, MAX_V_FOV);
}

/** The stage hold: the shot the visit opens on. */
export function stagePose(aspect: number): Pose {
  if (aspect < 1.4) return pose(0, 2.3, -99, 0, 9, portraitFov(52, aspect));
  return pose(0, 2, -95, 0, 9, 60);
}

/**
 * The shot of an exhibit: square on to the wall, its box fitted into the part of the view the page
 * leaves clear. `side`: the share of the view's width covered at the right (the details panel);
 * `bottom`: the share of its height covered at the bottom (the phone sheet). Both are met by moving
 * the camera, never by turning it.
 */
export function galleryPose(bay: Bay, aspect: number, side: number, bottom: number): Pose {
  const fov = portraitFov(GALLERY_FOV, aspect);
  const tv = Math.tan(fov * 0.5 * RAD);
  const th = tv * aspect;
  const sd = clamp(side, 0, 0.6);
  const bt = clamp(bottom, 0, 0.5);
  const d = clamp(Math.max((bay.w * FIT_W) / (2 * th * (1 - sd)), (bay.h * FIT_H) / (2 * tv * (1 - bt))), D_MIN, D_MAX);
  return pose(WALL_X - d, ART_CY + bt * d * tv, bay.z + sd * d * th, -90, 0, fov);
}

/** Where free roam starts walking from: its lens. */
export function startFov(aspect: number): number {
  return entranceFov(aspect);
}
export const START_POSE = (aspect: number): Pose => pose(0, EYE_H, 9, 0, START_PITCH, entranceFov(aspect));

/** Looking from (x, y, z) at a target. */
export function lookPose(x: number, y: number, z: number, tx: number, ty: number, tz: number, fov: number): Pose {
  const dx = tx - x;
  const dy = ty - y;
  const dz = tz - z;
  return pose(x, y, z, Math.atan2(-dx, -dz) / RAD, Math.atan2(dy, Math.hypot(dx, dz)) / RAD, fov);
}

/** The end of the tour: at the entrance, looking up at the marquee, its ink filling the frame's width. */
export function endPose(aspect: number): Pose {
  const z = 11;
  const fov = clamp((2 * Math.atan((SIGN_HALF_W * 1.12) / ((z - SIGN_Z) * aspect))) / RAD, 42, MAX_V_FOV);
  return lookPose(0, 1.8, z, 0, SIGN_Y - 0.5, SIGN_Z, fov);
}

/** A walk blocker on the floor plan: x0..x1 across the hall, z0..z1 along it. */
export interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

/** Each exhibit's plinth and rope line, the columns, and the stage deck with its steps (layout.gd `blockers`). */
export function blockers(plan: Plan): Rect[] {
  const out: Rect[] = [];
  for (const bay of plan.bays) {
    const hw = bay.w / 2 + 0.3;
    out.push({ x0: 2.85, z0: bay.z - hw, x1: HALF_W + 0.3, z1: bay.z + hw });
  }
  for (const z of [...plan.columns, 4]) {
    for (const sx of [-1, 1]) out.push({ x0: sx * 6.5 - 0.5, z0: z - 0.5, x1: sx * 6.5 + 0.5, z1: z + 0.5 });
  }
  out.push({ x0: -HALF_W - 0.3, z0: HALL_Z1 - 1, x1: HALF_W + 0.3, z1: ST_Z0 + 1.6 });
  return out;
}

/** The leaning plaque stand in front of an exhibit (layout.gd `plaque_org`, `plaque_rot`): its origin and lean. */
export const PLAQUE_X = 4.33;
export const PLAQUE_Y = 0.64;
export const PLAQUE_LEAN = -0.9;

/** How far a ray from (ox, oy) along (dx, dy) runs before a side wall, the floor or the ceiling (layout.gd `clip_len`). */
export function clipLen(ox: number, oy: number, dx: number, dy: number, maxLen: number): number {
  let l = maxLen;
  if (dx > 0.001) l = Math.min(l, (HALF_W - 0.05 - ox) / dx);
  else if (dx < -0.001) l = Math.min(l, (-HALF_W + 0.05 - ox) / dx);
  if (dy < -0.001) l = Math.min(l, -oy / dy);
  else if (dy > 0.001) l = Math.min(l, (WALL_H - 0.05 - oy) / dy);
  return Math.max(l, 0.1);
}
