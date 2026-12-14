import { clamp, lerp } from "./beat";
import { blockers, EYE_H, HALF_W, HALL_Z0, HALL_Z1, PLAYER_R, ST_Z0, WALL_X, type Plan, type Pose, type Rect } from "./hallPlan";

/**
 * The first-person walker, a port of museum/scripts/player.gd: a position at eye height, yaw and
 * pitch in degrees, smooth acceleration, and collision with the walls and the blockers (each
 * exhibit's plinth and rope line, the columns, the stage deck). The player is a circle on the floor
 * plan; each axis is moved separately and refused if the circle would overlap a blocker, so walking
 * into anything slides along it.
 */

export const FOCUS_NONE = -1;
export const FOCUS_STAGE = -2;
const FOCUS_DZ = 4;
const FOCUS_ANGLE = 50;
const WALK = 3.4;
const RUN = 6;
const ACCEL = 14;
const DECEL = 20;
/** Arrow-key turn, degrees per second at full speed, and how fast it gets there. */
const TURN_RATE = 120;
const TURN_ACCEL = 480;
const PITCH_LIMIT = 65;
const RAD = Math.PI / 180;

export const wrap180 = (a: number): number => ((((a + 180) % 360) + 360) % 360) - 180;
export const moveToward = (v: number, to: number, step: number): number => (Math.abs(to - v) <= step ? to : v + Math.sign(to - v) * step);

export class Player {
  x = 0;
  y = EYE_H;
  z = 9;
  yaw = 0;
  pitch = 0;
  private vx = 0;
  private vz = 0;
  private turnVel = 0;
  private blockers: Rect[];

  constructor(private plan: Plan) {
    this.blockers = blockers(plan);
  }

  setState(p: Pose): void {
    this.x = p.x;
    this.y = p.y;
    this.z = p.z;
    this.yaw = wrap180(p.yaw);
    this.pitch = clamp(p.pitch, -PITCH_LIMIT, PITCH_LIMIT);
    this.vx = this.vz = 0;
    this.turnVel = 0;
    this.settle();
  }

  /** Writes the player's pose into `out` (its lens is the caller's). */
  state(out: Pose): Pose {
    out.x = this.x;
    out.y = this.y;
    out.z = this.z;
    out.yaw = this.yaw;
    out.pitch = this.pitch;
    return out;
  }

  look(dYaw: number, dPitch: number): void {
    this.yaw = wrap180(this.yaw + dYaw);
    this.pitch = clamp(this.pitch + dPitch, -PITCH_LIMIT, PITCH_LIMIT);
  }

  /** mx: strafe right, my: forward (length <= 1). turn: -1..1, positive turns left. fast: 0..1 blends walking into running. */
  step(dt: number, mx: number, my: number, turn: number, fast: number): void {
    this.turnVel = moveToward(this.turnVel, turn * TURN_RATE, TURN_ACCEL * dt);
    this.yaw = wrap180(this.yaw + this.turnVel * dt);
    const a = this.yaw * RAD;
    let wx = -Math.sin(a) * my + Math.cos(a) * mx;
    let wz = -Math.cos(a) * my - Math.sin(a) * mx;
    const wl = Math.hypot(wx, wz);
    if (wl > 1) {
      wx /= wl;
      wz /= wl;
    }
    const speed = lerp(WALK, RUN, fast);
    wx *= speed;
    wz *= speed;
    const rate = (Math.hypot(wx, wz) > 0.01 ? ACCEL : DECEL) * dt;
    const dx = wx - this.vx;
    const dz = wz - this.vz;
    const dl = Math.hypot(dx, dz);
    if (dl <= rate || dl < 1e-9) {
      this.vx = wx;
      this.vz = wz;
    } else {
      this.vx += (dx / dl) * rate;
      this.vz += (dz / dl) * rate;
    }
    /* the stage hold is a little above eye height: settle to it once walking starts */
    this.y = moveToward(this.y, EYE_H, 1.5 * dt);
    if (!this.blocked(this.x + this.vx * dt, this.z)) this.x += this.vx * dt;
    else this.vx = 0;
    if (!this.blocked(this.x, this.z + this.vz * dt)) this.z += this.vz * dt;
    else this.vz = 0;
  }

  private blocked(x: number, z: number): boolean {
    const r = PLAYER_R;
    if (Math.abs(x) > HALF_W - r - 0.05 || z > HALL_Z0 - r - 0.05 || z < HALL_Z1 + r) return true;
    for (const b of this.blockers) {
      if (x >= b.x0 - r && x < b.x1 + r && z >= b.z0 - r && z < b.z1 + r) return true;
    }
    return false;
  }

  /** After a teleport or an auto-walk: if the player ended up inside a blocker, push out the shortest way. */
  private settle(): void {
    const r = PLAYER_R;
    for (const b of this.blockers) {
      if (!(this.x >= b.x0 - r && this.x < b.x1 + r && this.z >= b.z0 - r && this.z < b.z1 + r)) continue;
      const opts: [number, number][] = [
        [b.x0 - r - this.x - 0.01, 0],
        [b.x1 + r - this.x + 0.01, 0],
        [0, b.z0 - r - this.z - 0.01],
        [0, b.z1 + r - this.z + 0.01],
      ];
      let best = opts[0];
      for (const o of opts) if (Math.hypot(o[0], o[1]) < Math.hypot(best[0], best[1])) best = o;
      this.x += best[0];
      this.z += best[1];
    }
  }

  /** The exhibit the player is standing level with and facing, FOCUS_STAGE near the stage and facing it, else FOCUS_NONE. */
  focusCode(): number {
    const a = this.yaw * RAD;
    const fx = -Math.sin(a);
    const fz = -Math.cos(a);
    let best = FOCUS_NONE;
    let bestA = FOCUS_ANGLE;
    this.plan.bays.forEach((bay, b) => {
      if (Math.abs(this.z - bay.z) > Math.max(FOCUS_DZ, bay.w / 2 + 0.8)) return;
      const tx = WALL_X - this.x;
      const tz = bay.z - this.z;
      const tl = Math.hypot(tx, tz);
      if (tl > 14.5) return;
      const ang = Math.acos(clamp((fx * tx + fz * tz) / Math.max(tl, 1e-6), -1, 1)) / RAD;
      if (ang < bestA) {
        bestA = ang;
        best = b;
      }
    });
    if (best >= 0) return best;
    if (this.z < ST_Z0 + 22 && fz < -0.34) return FOCUS_STAGE;
    return FOCUS_NONE;
  }
}
