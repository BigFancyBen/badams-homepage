import { clamp, lerp, smoothstep } from "./beat";

/**
 * Where everything in the slice sits: a port of the parts of museum/scripts/layout.gd the spike
 * needs (the hall's dimensions, how an exhibit's pictures are arranged, the camera poses). Same
 * axes as the Godot scene: y up, the stage toward -z, the gallery wall at +x, metres.
 */

export const HALF_W = 7;
export const WALL_H = 9;
export const HALL_Z1 = -124;
export const ST_Z0 = -104;
export const ST_Z1 = -123;
export const DECK_H = 1.2;
export const TRUSS_Y = 8.2;
export const PIC_X = 6.92;
export const WALL_X = 6.95;
export const RUN_Z0 = -101;
const BOX_W = 6.2;
const BOX_H = 4.3;
export const ART_CY = 3.47;
const FRAME_B = 0.29;
const FRAME_GAP = 0.32;
/** The gap between neighbouring exhibits in the slice (the full hall works it out from the wall's length). */
const GAP = 3;
const GALLERY_FOV = 50;
const FIT_W = 1.2;
const FIT_H = 1.34;
const D_MIN = 4.2;
const D_MAX = 12;
const MAX_V_FOV = 112;
const PORTRAIT_H_FOV = 76;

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
  /** Where the slice of hall stops (the entrance end, toward +z). */
  zEnd: number;
}

/** One arrangement with the lead picture `s` metres tall (see layout.gd `_arrangement`). */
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

/** The arrangement nearest square at the largest size that fits the art box (layout.gd `arrange`). */
function arrange(aspects: number[]): Group {
  const kinds: ("single" | "top" | "side")[] = aspects.length > 1 ? ["top", "side"] : ["single"];
  let best: Group | null = null;
  let bestScore = Infinity;
  for (const kind of kinds) {
    let lo = 0.05;
    let hi = 8;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      const g = arrangement(kind, aspects, mid);
      if (g.w <= BOX_W + 1e-4 && g.h <= BOX_H + 1e-4) lo = mid;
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
  return best ?? arrange([aspects[0]]);
}

/** Lay the exhibits along the gallery wall from the stage end. `aspects`: each picture's width / height. */
export function planWall(aspects: number[][]): Plan {
  const bays: Bay[] = [];
  const columns: number[] = [];
  let z = RUN_Z0;
  aspects.forEach((a, i) => {
    const g = arrange(a.slice(0, 3));
    bays.push({ z: z + g.w / 2, w: g.w, h: g.h, pics: g.pics });
    z += g.w;
    if (i < aspects.length - 1) columns.push(z + GAP / 2);
    z += GAP;
  });
  return { bays, columns, zEnd: z + 14 };
}

/** A camera pose; angles in degrees, forward is (-sin yaw, -cos yaw) as in the Godot scene. */
export interface Pose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  fov: number;
}

/** The vertical lens to use at this aspect for one authored as `vLand` degrees in landscape (layout.gd `portrait_fov`). */
function portraitFov(vLand: number, aspect: number): number {
  if (aspect >= 1) return vLand;
  const rad = Math.PI / 180;
  let k = Math.tan(PORTRAIT_H_FOV * 0.5 * rad) / Math.tan(30 * rad);
  k = lerp(k, 1, clamp((aspect - 0.6) / 0.4, 0, 1));
  return Math.min((2 * Math.atan((Math.tan(vLand * 0.5 * rad) * k) / aspect)) / rad, MAX_V_FOV);
}

function stagePose(aspect: number): Pose {
  if (aspect < 1.4) return { x: 0, y: 2.3, z: -99, yaw: 0, pitch: 9, fov: portraitFov(52, aspect) };
  return { x: 0, y: 2, z: -95, yaw: 0, pitch: 9, fov: 60 };
}

/** Square on to the wall, the exhibit's box fitted into the view (layout.gd `gallery_pose`, nothing covering the view). */
function galleryPose(bay: Bay, aspect: number): Pose {
  const fov = portraitFov(GALLERY_FOV, aspect);
  const tv = Math.tan((fov * Math.PI) / 360);
  const th = tv * aspect;
  const d = clamp(Math.max((bay.w * FIT_W) / (2 * th), (bay.h * FIT_H) / (2 * tv)), D_MIN, D_MAX);
  return { x: WALL_X - d, y: ART_CY, z: bay.z, yaw: -90, pitch: 0, fov };
}

/** Every stop in order: the stage, each exhibit, then a look back down the hall from the slice's end. */
export function stops(plan: Plan, aspect: number): Pose[] {
  const last = plan.bays[plan.bays.length - 1];
  return [
    stagePose(aspect),
    ...plan.bays.map((b) => galleryPose(b, aspect)),
    { x: 0, y: 2.6, z: last.z + last.w / 2 + 9, yaw: 0, pitch: 1, fov: portraitFov(66, aspect) },
  ];
}

/** The pose at tour position `u` (0 the first stop, 1 the second, and so on), eased between neighbours. */
export function poseAt(list: Pose[], u: number, out: Pose): Pose {
  const i = Math.min(Math.floor(u), list.length - 2);
  const a = list[i];
  const b = list[i + 1];
  const f = smoothstep(0, 1, u - i);
  out.x = lerp(a.x, b.x, f);
  out.y = lerp(a.y, b.y, f);
  out.z = lerp(a.z, b.z, f);
  out.yaw = lerp(a.yaw, b.yaw, f);
  out.pitch = lerp(a.pitch, b.pitch, f);
  out.fov = lerp(a.fov, b.fov, f);
  return out;
}

/** How far a ray from (ox, oy) along (dx, dy) runs before a side wall, the floor or the ceiling (layout.gd `clip_len`). */
export function clipLen(ox: number, oy: number, dx: number, dy: number, maxLen: number): number {
  let l = maxLen;
  if (dx > 0.001) l = Math.min(l, (HALF_W - 0.05 - ox) / dx);
  else if (dx < -0.001) l = Math.min(l, (-HALF_W + 0.05 - ox) / dx);
  if (dy < -0.001) l = Math.min(l, -oy / dy);
  else if (dy > 0.001) l = Math.min(l, (WALL_H - 0.05 - oy) / dy);
  return Math.max(l, 0.1);
}
