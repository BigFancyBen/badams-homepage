import type { MuseumBridge } from "../museum/museumBridge";
import { clamp, lerp, smoothstep } from "./beat";
import { ART_CY, bayAt, copyPose, endPose, EYE_H, galleryPose, mixPose, pose as makePose, stagePose, startFov, WALL_X, type Plan, type Pose } from "./hallPlan";
import { FOCUS_NONE, FOCUS_STAGE, moveToward, Player, wrap180 } from "./player";
import { TouchControls } from "./touch";

/**
 * The camera: the stage hold, the tour along the gallery wall, scrolling, free walk, and the
 * conversation with the page. A port of museum/scripts/main.gd, which documents the behaviour in
 * full; in short:
 *
 * The visit opens on the stage hold and stays there (tour state "stage") until the page sends
 * `browse`. The tour then holds each exhibit about HOLD_BARS bars, moving on bar lines, and ends at
 * the entrance looking up at the marquee ("end"). Tour position `t`: 0 the stage, 1..n the
 * exhibits, n+1 the end.
 *
 * Modes: TRANS (a timed, eased move with a turn: to and from the stage and the end, and flights in
 * free roam), GALLERY (a slide along the gallery wall, square on, never turning) and PLAY (the
 * stage hold, the end and free walk: the player stands at the held pose).
 *
 * Scroll navigation (the default): the page sums wheel, trackpad and swipe distance and one gesture
 * moves one stop. Free roam: WASD and the arrows, the mouse while the pointer is locked, or the
 * touch stick. Either way a click or tap on an exhibit goes there.
 *
 * The page's panels cover part of the view at an exhibit (`framing()`); the exhibit shots fit the
 * pictures into the rest by moving the camera, so nothing moves when a panel opens.
 */

const TRANS = 1;
const PLAY = 2;
const GALLERY = 3;

/** The move between the stage hold and the gallery, seconds. */
const PULL_SECONDS = 3.2;
/** An exhibit is held about this many bars, then the move starts on a bar line. */
const HOLD_BARS = 8;
/** Rate (1/s) the shot follows the page's panels opening or closing at. */
const PANEL_EASE = 5;
/** A visitor's step to the neighbouring exhibit, and the tour's own move, seconds. */
const GLIDE_STEP_S = 0.85;
const GLIDE_TOUR_S = 2.6;
/** A jump along the wall of more exhibits than this dips to black; so does a timed flight longer than DIP_DIST metres. */
const DIP_STOPS = 2;
const DIP_DIST = 24;
const DIP_OUT = 0.16;
const DIP_IN = 0.4;
const MOUSE_DEG_PER_PX = 0.15;
/** A single motion event this large (px) is a browser glitch on locking, not a look. */
const MOUSE_SPIKE = 400;
const MOUSE_SMOOTH = 30;
/** The bounded look while the camera is on a tour shot, degrees. */
const GLANCE_YAW = 30;
const GLANCE_PITCH = 20;
const GLANCE_RETURN = 0.8;
const FOCUS_SETTLE = 0.25;
const SHEET_EASE = 6;
/** CSS px a scroll gesture must cover to move a stop. */
const STEP_PX = 40;
const TAP_MS = 500;
const TAP_SLOP = 12;
const RAD = Math.PI / 180;

const ease = (u: number): number => {
  const x = clamp(u, 0, 1);
  return x * x * x * (x * (x * 6 - 15) + 10);
};
const fposmod = (a: number, b: number): number => ((a % b) + b) % b;

export interface TourOptions {
  canvas: HTMLCanvasElement;
  plan: Plan;
  /** The exhibits' ids, in wall order. */
  ids: string[];
  /** The page's side of the conversation (window.museumBridge), or null to run without a page. */
  bridge: MuseumBridge | null;
  mobile: boolean;
  /** Hold this tour position with no input and no drift: for screenshots and measurements. */
  shot?: number;
}

export class Tour {
  /** The camera to draw with this frame. */
  readonly pose: Pose = makePose(0, 2, -95, 0, 9, 60);
  /** 0..1: how far the view has faded to black on a long jump. */
  fade = 0;
  /** The exhibit in focus, or -1. */
  focusBay = -1;
  /** Where the camera is heading along the hall (for loading what it is about to see). */
  aheadZ = -95;

  private canvas: HTMLCanvasElement;
  private plan: Plan;
  private ids: string[];
  private bridge: MuseumBridge | null;
  private mobile: boolean;
  private n: number;
  private player: Player;
  private controls: TouchControls;
  private shot: number;

  private mode = PLAY;
  private aspect = 16 / 9;
  private viewH = 1;
  private started = false;
  private state: Pose = makePose(0, 2, -95, 0, 9, 60);
  private fov = 60;
  private fovGoal = 60;
  private insetCss = 0;
  private sheetPitch = 0;
  private frameSide = 0;
  private frameBottom = 0;
  private frameSideGoal = 0;
  private frameBottomGoal = 0;

  private gs = 1;
  private gv = 0;
  private gP0 = 1;
  private gV0 = 0;
  private gDur = 0;
  private gEl = 0;
  private gSettled = true;
  private dip = 0;
  private dipPhase = 0;

  private stageAspect = -1;
  private tour: "stage" | "touring" | "paused" | "end" = "stage";
  private t = 0;
  private playing = false;
  private departBar = -1;
  private barAbs = 0;
  private barLast = -1;
  private reduced = false;
  private driftW = 0;
  private driftClock = 0;
  private drift = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };

  private trFrom: Pose = makePose(0, 0, 0, 0, 0, 60);
  private trTo: Pose = makePose(0, 0, 0, 0, 0, 60);
  private trT = 0;
  private trDur = 1;
  private trLift = { x: 0, y: 0, z: 0 };
  private trTurn = 0;
  private trSlowTurn = false;
  private trFromT = 0;

  private focusCode = -99;
  private focusCand = -99;
  private focusCandT = 0;
  private walkIdle = 1;

  private mouseDown = false;
  private mouseMs = 0;
  private captureClick = false;
  private locked = false;
  private lookYaw = 0;
  private lookPitch = 0;
  private glanceYaw = 0;
  private glancePitch = 0;
  private glanceReturn = 0;
  private insetPoll = 0;
  private dbgPoll = 0;

  private free = false;
  private acc = 0;
  private gestureUsed = false;
  private queued = 0;
  private pressX = 0;
  private pressY = 0;
  private pressMs = 0;
  private pressMoved = false;
  private pressId = -1;
  private keys = new Set<string>();
  private touchLook = { yaw: 0, pitch: 0 };

  constructor(o: TourOptions) {
    this.canvas = o.canvas;
    this.plan = o.plan;
    this.ids = o.ids;
    this.bridge = o.bridge;
    this.mobile = o.mobile;
    this.n = o.plan.bays.length;
    this.shot = o.shot ?? -1;
    this.player = new Player(o.plan);
    this.controls = new TouchControls(o.canvas, (x, y) => this.tap(x, y));
    const c = this.canvas;
    c.addEventListener("keydown", this.onKeyDown);
    c.addEventListener("keyup", this.onKeyUp);
    c.addEventListener("blur", this.onBlur);
    c.addEventListener("pointerdown", this.onPointerDown);
    c.addEventListener("pointerup", this.onPointerUp);
    c.addEventListener("pointermove", this.onPointerMove);
    c.addEventListener("pointercancel", this.onBlur);
    c.addEventListener("pointerleave", this.onLeave);
    if (this.shot >= 0) this.focusBay = this.shot >= 1 && this.shot <= this.n ? this.shot - 1 : -1;
    else this.holdStage();
    this.fov = this.fovGoal = this.state.fov;
    this.updateCamera();
  }

  /** Tour position: 0 the stage, 1..n the exhibits, n+1 the end. */
  get stop(): number {
    return this.t;
  }

  /** The first frame is on screen: the visitor has control. */
  start(): void {
    if (this.started) return;
    this.started = true;
    if (this.shot >= 0) return;
    this.emitFocus(FOCUS_STAGE, true);
    this.bridge?.onTour(this.tour);
    this.bridge?.onIntroDone();
  }

  /** One frame. `bar` is the song position in bars and `nbars` the loop's length; `viewH` the canvas height in CSS px. */
  update(dt: number, aspect: number, bar: number, nbars: number, viewH: number): void {
    this.aspect = aspect;
    this.viewH = viewH;
    this.tickLock();
    const b = this.bridge;
    if (b) {
      for (let i = 0; i < 8; i++) {
        const c = String(b.pollCommand());
        if (c === "") break;
        this.command(c);
      }
      this.pollScroll();
    }
    if (this.shot < 0) {
      this.tickLook(dt);
      this.tickPanel(dt);
      this.tickSheet(dt);
      if (this.mode === TRANS) this.tickTrans(dt);
      else if (this.mode === PLAY) this.tickPlay(dt);
      else this.tickGallery(dt);
      this.tickDip(dt);
      this.pollPage(dt);
      if (this.holding() && this.playing && this.departBar >= 0 && this.barAbs >= this.departBar) {
        this.departBar = -1;
        this.go(this.t + 1, true, true);
      }
    }
    this.controls.enabled = this.mobile && this.shot < 0 && this.free;
    this.controls.inset = this.insetCss;
    this.controls.paint();
    this.updateCamera();
    /* song bars passed since the start, unwrapped across the loop (departures are bar lines) */
    if (this.barLast >= 0) {
      let d = bar - this.barLast;
      if (d < -nbars * 0.5) d += nbars;
      this.barAbs += Math.max(d, 0);
    }
    this.barLast = bar;
    const ahead = this.mode === TRANS ? this.trTo : this.tourPose(this.t);
    this.aheadZ = this.free || this.shot >= 0 ? this.pose.z : ahead.z;
  }

  dispose(): void {
    const c = this.canvas;
    c.removeEventListener("keydown", this.onKeyDown);
    c.removeEventListener("keyup", this.onKeyUp);
    c.removeEventListener("blur", this.onBlur);
    c.removeEventListener("pointerdown", this.onPointerDown);
    c.removeEventListener("pointerup", this.onPointerUp);
    c.removeEventListener("pointermove", this.onPointerMove);
    c.removeEventListener("pointercancel", this.onBlur);
    c.removeEventListener("pointerleave", this.onLeave);
    this.controls.dispose();
  }

  /* ---------------------------------------------------------------- the page */

  private pollPage(dt: number): void {
    const b = this.bridge;
    if (!b) return;
    this.insetPoll -= dt;
    if (this.insetPoll <= 0) {
      this.insetPoll = 0.1;
      this.insetCss = Math.max(0, Number(b.bottomInset()) || 0);
      const parts = String(b.framing()).split(",").map(Number);
      if (parts.length === 4 && parts[2] > 1 && parts[3] > 1) {
        this.frameSideGoal = clamp(parts[0] / parts[2], 0, 0.6);
        this.frameBottomGoal = clamp(parts[1] / parts[3], 0, 0.5);
      }
    }
    this.dbgPoll -= dt;
    if (this.dbgPoll <= 0) {
      this.dbgPoll = 0.2;
      this.reduced = Boolean(b.reducedMotion());
      const dm = this.mode === GALLERY ? (this.gSettled ? PLAY : TRANS) : this.mode;
      const s = this.state;
      b.debugPos = `${s.x.toFixed(2)},${s.y.toFixed(2)},${s.z.toFixed(2)},${s.yaw.toFixed(1)},${dm}`;
      (b as MuseumBridge & { debugGlance?: string }).debugGlance = `${this.glanceYaw.toFixed(1)},${this.glancePitch.toFixed(1)}`;
    }
  }

  private setTour(s: Tour["tour"]): void {
    if (s === this.tour) return;
    this.tour = s;
    this.bridge?.onTour(s);
  }

  private command(c: string): void {
    if (this.shot >= 0) return;
    const n = this.n;
    if (c === "browse") this.go(1, true);
    else if (c === "next") {
      if (this.t <= n) this.go(this.t + 1, this.tour !== "paused");
    } else if (c === "prev") {
      if (this.t > 0) this.go(this.t - 1, this.tour !== "paused");
    } else if (c === "home") this.go(n + 1, false);
    else if (c.startsWith("goto:")) {
      const id = c.slice(5);
      if (id === "stage") this.go(0, false);
      else if (id === "entrance") this.go(n + 1, false);
      else {
        const i = this.ids.indexOf(id);
        if (i >= 0) this.go(i + 1, false);
      }
    } else if (c === "mode:free") this.setFree(true);
    else if (c === "mode:scroll") this.setFree(false);
    else if (c === "tour:pause") {
      if (this.tour === "touring") this.pauseTour();
    } else if (c === "tour:play") {
      if (this.tour === "paused" && this.t > 0 && this.t <= n) {
        this.playing = true;
        this.setTour("touring");
        if (this.holding()) this.departBar = Math.ceil(this.barAbs + 1.5);
      } else if (this.tour !== "touring") {
        /* at the stage or the end (or paused there): start the tour over */
        this.go(1, true);
      }
    }
  }

  /* ---------------------------------------------------------------- camera */

  private updateCamera(): void {
    const p = this.pose;
    if (this.shot >= 0) {
      copyPose(p, this.shot >= 1 && this.shot <= this.n ? this.galleryState(this.shot) : this.tourPose(this.shot));
      return;
    }
    copyPose(p, this.state);
    p.fov = this.fov;
    if (this.mode !== TRANS) {
      p.x += this.drift.x;
      p.y += this.drift.y;
      p.z += this.drift.z;
      p.yaw += this.drift.yaw;
      p.pitch += this.drift.pitch;
    }
    p.yaw += this.glanceYaw;
    p.pitch += this.glancePitch + this.sheetPitch;
    this.fade = this.dip * this.dip * (3 - 2 * this.dip);
  }

  /** The camera as the viewer sees it right now (the hold's drift included), so a move starts from exactly what is on screen. */
  private shownState(): Pose {
    const s = copyPose(makePose(0, 0, 0, 0, 0, 0), this.state);
    if (this.mode !== TRANS) {
      s.x += this.drift.x;
      s.y += this.drift.y;
      s.z += this.drift.z;
      s.yaw += this.drift.yaw;
      s.pitch += this.drift.pitch;
    }
    return s;
  }

  private playerState(): Pose {
    this.player.state(this.state);
    this.state.fov = this.fov;
    return this.state;
  }

  /** Camera pose for tour position t: 0 the stage hold, 1..n the exhibits, n+1 the marquee at the entrance. */
  private tourPose(t: number): Pose {
    if (t <= 0) return stagePose(this.aspect);
    if (t > this.n) return endPose(this.aspect);
    return galleryPose(this.plan.bays[t - 1], this.aspect, this.frameSide, this.frameBottom);
  }

  /** The camera at position s along the gallery: the two exhibit shots either side, blended. */
  private galleryState(s: number): Pose {
    const n = Math.max(this.n, 1);
    const i0 = clamp(Math.floor(s), 1, n);
    const i1 = Math.min(i0 + 1, n);
    const f = clamp(s - i0, 0, 1);
    const a = this.tourPose(i0);
    if (i1 === i0 || f <= 0) return a;
    return mixPose(a, a, this.tourPose(i1), f);
  }

  /* ---------------------------------------------------------------- tour and transitions */

  /** Stand on the stage hold, fitted to the current aspect (also after a resize while it is held). */
  private holdStage(): void {
    const sp = stagePose(this.aspect);
    this.stageAspect = this.aspect;
    this.player.setState(sp);
    this.fov = this.fovGoal = sp.fov;
    this.playerState();
    this.t = 0;
  }

  /**
   * Set up a timed move: a quadratic curve through the midpoint plus half of the lift, and a yaw
   * sweep that turns the way the camera is travelling. stageMove: to or from the stage hold, a short
   * step back up the hall with the turn eased into the middle.
   */
  private setupMove(from: Pose, to: Pose, stageMove: boolean): void {
    copyPose(this.trFrom, from);
    copyPose(this.trTo, to);
    this.trLift = stageMove ? { x: -1.6, y: 1, z: 6 } : { x: 0, y: 0.35, z: 0 };
    this.trSlowTurn = stageMove;
    const raw = fposmod(to.yaw - from.yaw, 360);
    let d = wrap180(to.yaw - from.yaw);
    if (Math.abs(d) > 150) {
      const y0 = wrap180(from.yaw);
      const towardEntrance = to.z > from.z;
      d = y0 > 0 === towardEntrance ? raw : raw - 360;
    }
    this.trTurn = d;
  }

  private beginTrans(from: Pose, to: Pose, dur: number, stageMove: boolean): void {
    from.fov = this.fov;
    this.setupMove(from, to, stageMove);
    this.trT = 0;
    this.trDur = Math.max(dur, 0.05);
    this.mode = TRANS;
    this.glanceReturn = GLANCE_RETURN;
  }

  /** The camera along the current move at eased progress e, into `state`. */
  private mixMove(e: number): void {
    const a = this.trFrom;
    const b = this.trTo;
    const om = 1 - e;
    const er = this.trSlowTurn ? e * e * (3 - 2 * e) : e;
    const s = this.state;
    const w0 = om * om;
    const w1 = 2 * om * e;
    const w2 = e * e;
    s.x = a.x * w0 + ((a.x + b.x) / 2 + this.trLift.x) * w1 + b.x * w2;
    s.y = a.y * w0 + ((a.y + b.y) / 2 + this.trLift.y) * w1 + b.y * w2;
    s.z = a.z * w0 + ((a.z + b.z) / 2 + this.trLift.z) * w1 + b.z * w2;
    s.yaw = a.yaw + this.trTurn * er;
    s.pitch = lerp(a.pitch, b.pitch, er);
    s.fov = lerp(a.fov, b.fov, er);
  }

  private tickTrans(dt: number): void {
    this.trT += dt;
    const u = this.trT / this.trDur;
    this.mixMove(ease(u));
    this.fov = this.state.fov;
    const mv = this.moveInput();
    if (Math.hypot(mv.x, mv.y) > 0.01 || this.turnInput() !== 0) {
      /* the visitor took over: keep walking from here */
      this.player.setState(this.state);
      this.fovGoal = this.fov;
      this.mode = PLAY;
      this.pauseTour();
      return;
    }
    if (u < 1) return;
    this.fov = this.fovGoal = this.trTo.fov;
    if (!this.free && this.t >= 1 && this.t <= this.n) {
      /* landed on an exhibit: from here the camera is on the gallery wall */
      this.mode = GALLERY;
      this.gs = this.t;
      this.gv = 0;
      this.gDur = 0;
      this.gEl = 0;
      this.gSettled = true;
      copyPose(this.state, this.galleryState(this.gs));
    } else {
      this.player.setState(this.trTo);
      this.playerState();
      this.mode = PLAY;
    }
    this.focusCand = -99;
    this.driftW = 0;
    this.arrive();
    /* a wheel still spinning moves on from here */
    this.gestureUsed = false;
    if (this.queued !== 0) {
      const q = this.queued;
      this.queued = 0;
      this.step(q);
    }
  }

  /**
   * Slide along the wall to exhibit t. The slide starts from where the camera is and how fast it is
   * already going, so a step taken during a slide carries on into the next without stopping.
   */
  private glideTo(t: number, auto: boolean): void {
    this.t = t;
    this.gSettled = false;
    const dist = Math.abs(t - this.gs);
    const dur = auto ? GLIDE_TOUR_S : GLIDE_STEP_S * Math.min(1 + 0.3 * Math.max(dist - 1, 0), 1.6);
    this.slide(this.gs, this.gv, dur * (this.reduced ? 0.5 : 1));
    if (dist > DIP_STOPS + 0.5 && this.dipPhase === 0) this.dipPhase = 1;
    this.queued = 0;
    this.glanceReturn = GLANCE_RETURN;
  }

  /** Start a slide from p0 at speed v0 (exhibits per second) to `t`, eased to rest, over dur seconds. */
  private slide(p0: number, v0: number, dur: number): void {
    this.gP0 = p0;
    this.gV0 = v0;
    this.gDur = Math.max(dur, 0.05);
    this.gEl = 0;
  }

  private tickGallery(dt: number): void {
    const moving = this.gEl < this.gDur;
    if (moving) {
      this.gEl = Math.min(this.gEl + dt, this.gDur);
      /* a cubic from (p0, v0) to (t, at rest): eases in from a standstill, carries on from a slide */
      const d = this.gDur;
      const u = this.gEl / d;
      const p1 = this.t;
      const u2 = u * u;
      const u3 = u2 * u;
      this.gs = (2 * u3 - 3 * u2 + 1) * this.gP0 + (u3 - 2 * u2 + u) * d * this.gV0 + (3 * u2 - 2 * u3) * p1;
      this.gv = ((6 * u2 - 6 * u) * this.gP0 + (3 * u2 - 4 * u + 1) * d * this.gV0 + (6 * u - 6 * u2) * p1) / d;
      /* nearly there: a wheel still turning (or a long swipe) may take the next step */
      if (u > 0.85) this.gestureUsed = false;
    } else {
      this.gs = this.t;
      this.gv = 0;
      if (!this.gSettled) {
        this.gSettled = true;
        this.driftW = 0;
        this.arrive();
        this.gestureUsed = false;
      }
    }
    this.tickDrift(dt, moving);
    copyPose(this.state, this.galleryState(this.gs));
    this.fov = this.fovGoal = this.state.fov;
  }

  /** The dip to black on a long jump: fade out, cut most of the way, fade back in. */
  private tickDip(dt: number): void {
    if (this.dipPhase === 1) {
      this.dip = Math.min(1, this.dip + dt / DIP_OUT);
      if (this.dip >= 1) {
        if (this.mode === GALLERY) {
          const gap = this.t - this.gs;
          if (Math.abs(gap) > 0.6) {
            this.gs = this.t - Math.sign(gap) * 0.6;
            this.gv = Math.sign(gap) * 1.2;
            this.slide(this.gs, this.gv, GLIDE_STEP_S * (this.reduced ? 0.5 : 1));
          }
        } else if (this.mode === TRANS) {
          this.trT = Math.max(this.trT, this.trDur * 0.72);
        }
        this.dipPhase = 2;
      }
    } else if (this.dipPhase === 2) {
      this.dip = Math.max(0, this.dip - dt / DIP_IN);
      if (this.dip <= 0) this.dipPhase = 0;
    }
  }

  /**
   * Go to tour position t. play: keep the tour running from there; otherwise pause there. auto: the
   * tour's own move (slower along the wall). Between exhibits it slides; anything else is a timed move.
   */
  private go(t: number, play: boolean, auto = false): void {
    const n = this.n;
    t = clamp(t, 0, n + 1);
    this.trFromT = this.t;
    this.playing = play;
    this.departBar = -1;
    this.setTour(play ? "touring" : "paused");
    this.bridge?.onWalk(false);
    if (this.mode === GALLERY && t >= 1 && t <= n) {
      this.glideTo(t, auto);
      this.emitFocus(t - 1, true);
      return;
    }
    const stageMove = (this.t === 0) !== (t === 0);
    this.t = t;
    const to = this.tourPose(t);
    if (this.free && t >= 1 && t <= n) {
      /* free roam walks on from here: land at eye height, looking up at the pictures */
      to.pitch = Math.atan2(ART_CY - EYE_H, Math.abs(WALL_X - to.x)) / RAD;
      to.y = EYE_H;
    }
    const from = this.shownState();
    const dist = Math.hypot(from.x - to.x, from.y - to.y, from.z - to.z);
    let dur = stageMove ? PULL_SECONDS : clamp(1.8 + dist / 8, 2.2, 3.4);
    if (this.reduced) dur = Math.min(dur * 0.4, 1.2);
    this.beginTrans(from, to, dur, stageMove);
    if (dist > DIP_DIST && this.dipPhase === 0) this.dipPhase = 1;
    this.emitFocus(t === 0 ? FOCUS_STAGE : t > n ? FOCUS_NONE : t - 1, true);
  }

  /** A move is done: hold. A playing tour sets its next departure to a bar line about HOLD_BARS on. */
  private arrive(): void {
    if (this.t === 0) {
      this.playing = false;
      this.setTour("stage");
    } else if (this.t > this.n) {
      this.playing = false;
      this.setTour("end");
    } else if (this.playing) {
      this.departBar = Math.ceil(this.barAbs + HOLD_BARS);
    }
  }

  private pauseTour(): void {
    this.playing = false;
    this.departBar = -1;
    this.setTour("paused");
  }

  /** At rest on the stage hold, an exhibit or the end (not on the way to one). */
  private holding(): boolean {
    return this.mode === PLAY || (this.mode === GALLERY && this.gSettled);
  }

  /* ---------------------------------------------------------------- scroll */

  /** Into free roam the walker takes over exactly what is on screen; back to scrolling the camera glides to the nearest stop. */
  private setFree(on: boolean): void {
    if (on === this.free) return;
    this.free = on;
    this.controls.reset();
    this.pressId = -1;
    if (on) {
      if (this.mode !== PLAY) {
        this.player.setState(this.shownState());
        this.fovGoal = this.fov;
        this.playerState();
        this.mode = PLAY;
      }
      if (this.tour === "touring") this.pauseTour();
      return;
    }
    this.releaseLock();
    this.go(this.nearestStop(), false);
  }

  /** The tour position nearest the camera: the one in focus, else the closest pose. */
  private nearestStop(): number {
    if (this.focusCode >= 0) return this.focusCode + 1;
    if (this.focusCode === FOCUS_STAGE) return 0;
    let best = 0;
    let bestD = Infinity;
    for (let t = 0; t < this.n + 2; t++) {
      const p = this.tourPose(t);
      const d = Math.hypot(p.x - this.state.x, p.y - this.state.y, p.z - this.state.z);
      if (d < bestD) {
        bestD = d;
        best = t;
      }
    }
    return best;
  }

  /** Read the page's scrolled distance (always, so none piles up while free roaming) and turn each gesture into one stop. */
  private pollScroll(): void {
    const b = this.bridge;
    if (!b) return;
    const px = Number(b.scrollDelta()) || 0;
    const held = Boolean(b.scrollHeld());
    if (this.free || !this.started || this.shot >= 0) return;
    if (px === 0) {
      if (!held) {
        this.gestureUsed = false;
        this.acc = 0;
      }
      return;
    }
    /* a press that scrolled is a swipe, not a tap */
    this.pressMoved = true;
    if (this.acc !== 0 && Math.sign(px) !== Math.sign(this.acc)) {
      /* turned the other way: a new gesture */
      this.acc = 0;
      this.gestureUsed = false;
    }
    this.acc += px;
    if (!this.gestureUsed && Math.abs(this.acc) >= STEP_PX) {
      this.gestureUsed = true;
      const dir = this.acc > 0 ? 1 : -1;
      this.acc = 0;
      this.step(dir);
    }
  }

  /** Move one stop on (+1) or back (-1). During a move the same way it queues one more stop; the other way turns back at once. */
  private step(dir: number): void {
    if (this.mode === TRANS && Math.sign(this.t - this.trFromT) === dir) {
      this.queued = dir;
      return;
    }
    this.queued = 0;
    const to = clamp(this.t + dir, 0, this.n + 1);
    /* already at the end it is pushing against */
    if (to === this.t && this.mode !== TRANS) return;
    this.go(to, false);
  }

  /* ---------------------------------------------------------------- free walk */

  private moveInput(): { x: number; y: number } {
    if (!this.free) return { x: 0, y: 0 };
    const k = this.keys;
    let x = (k.has("KeyD") ? 1 : 0) - (k.has("KeyA") ? 1 : 0) + this.controls.moveX;
    let y = (k.has("KeyW") || k.has("ArrowUp") ? 1 : 0) - (k.has("KeyS") || k.has("ArrowDown") ? 1 : 0) + this.controls.moveY;
    const l = Math.hypot(x, y);
    if (l > 1) {
      x /= l;
      y /= l;
    }
    return { x, y };
  }

  private turnInput(): number {
    if (!this.free) return 0;
    return (this.keys.has("ArrowLeft") ? 1 : 0) - (this.keys.has("ArrowRight") ? 1 : 0);
  }

  private tickPlay(dt: number): void {
    if (this.tour === "stage" && Math.abs(this.aspect - this.stageAspect) > 1e-4) this.holdStage();
    const mv = this.moveInput();
    const turn = this.turnInput();
    const stick = Math.hypot(this.controls.moveX, this.controls.moveY);
    const fast = Math.max(this.keys.has("ShiftLeft") || this.keys.has("ShiftRight") ? 1 : 0, smoothstep(0.75, 1, stick) * 0.55);
    const active = Math.hypot(mv.x, mv.y) > 0.01 || turn !== 0;
    const lk = this.touchLook;
    this.controls.consumeLook(lk);
    const looked = lk.yaw !== 0 || lk.pitch !== 0;
    if (active) {
      if (this.walkIdle > 0.5) this.bridge?.onWalk(true);
      this.walkIdle = 0;
      this.fovGoal = startFov(this.aspect);
      if (this.tour !== "paused") this.pauseTour();
    } else {
      this.walkIdle += dt;
      if (looked && this.tour === "touring") this.pauseTour();
    }
    this.player.look(lk.yaw, lk.pitch);
    this.tickDrift(dt, active || looked);
    this.player.step(dt, mv.x, mv.y, turn, fast);
    this.fov = lerp(this.fov, this.fovGoal, 1 - Math.exp(-dt * 3));
    this.playerState();
    /* which exhibit the walker is at, once it has been the same one for a moment */
    const code = this.player.focusCode();
    if (code === this.focusCode) {
      this.focusCand = code;
    } else if (code !== this.focusCand) {
      this.focusCand = code;
      this.focusCandT = 0;
    } else {
      this.focusCandT += dt;
      if (this.focusCandT >= FOCUS_SETTLE) this.emitFocus(code, false);
    }
  }

  /** The held shots drift a little so they never freeze; off as soon as the visitor takes over, and for reduced motion. */
  private tickDrift(dt: number, input: boolean): void {
    const holding = this.tour === "stage" || this.tour === "touring" || this.tour === "end";
    const want = holding && !input && !this.reduced ? 1 : 0;
    this.driftW = moveToward(this.driftW, want, dt * (want > 0 ? 0.6 : 4));
    this.driftClock += dt;
    const k = this.driftW;
    const d = this.drift;
    if (k <= 0) {
      d.x = d.y = d.z = d.yaw = d.pitch = 0;
      return;
    }
    const amp = (this.t === 0 ? 0.3 : this.t > this.n ? 0.35 : 0.2) * k;
    const c = this.driftClock;
    d.x = Math.sin(c * 0.31) * 0.34 * amp;
    d.y = Math.sin(c * 0.23 + 1) * 0.14 * amp;
    d.z = Math.sin(c * 0.17 + 2) * 0.45 * amp;
    d.yaw = Math.sin(c * 0.21 + 0.5) * 1.1 * amp;
    d.pitch = Math.sin(c * 0.27) * 0.45 * amp;
  }

  private emitFocus(code: number, force: boolean): void {
    if (code === this.focusCode && !force) return;
    this.focusCode = this.focusCand = code;
    this.focusBay = code >= 0 ? code : -1;
    if (code >= 0) this.t = code + 1;
    else if (code === FOCUS_STAGE) this.t = 0;
    this.bridge?.onFocus(code === FOCUS_STAGE ? "stage" : code < 0 ? "" : this.ids[code]);
  }

  /* ---------------------------------------------------------------- panels */

  /** The share of the view the page's panels cover eases toward what the page says, so closing the details panel slides the shot over. */
  private tickPanel(dt: number): void {
    const k = 1 - Math.exp(-dt * PANEL_EASE);
    this.frameSide = lerp(this.frameSide, this.frameSideGoal, k);
    this.frameBottom = lerp(this.frameBottom, this.frameBottomGoal, k);
  }

  /** Phones: while an exhibit is held, pitch up (eased) for whatever the bottom sheet covers beyond its folded height. */
  private tickSheet(dt: number): void {
    let goal = 0;
    const holding = this.t >= 1 && this.t <= this.n && (this.tour === "touring" || this.tour === "paused");
    if (holding && this.frameBottomGoal > 0 && this.insetCss > 0) {
      const cover = clamp(this.insetCss / Math.max(this.viewH, 1), 0, 0.5);
      if (cover > this.frameBottom) {
        const tv = Math.tan(this.fov * 0.5 * RAD);
        goal = -(Math.atan(cover * tv) - Math.atan(this.frameBottom * tv)) / RAD;
      }
    }
    this.sheetPitch = lerp(this.sheetPitch, goal, 1 - Math.exp(-dt * SHEET_EASE));
  }

  /* ---------------------------------------------------------------- look */

  /** Keep the pointer lock honest: it is only for free roam on desktop, and the browser drops it on its own (Esc). */
  private tickLock(): void {
    if (this.mobile || this.shot >= 0) return;
    const held = document.pointerLockElement === this.canvas;
    if (!this.free && held) this.releaseLock();
    this.locked = this.free && held;
    if (!this.locked) {
      this.mouseDown = false;
      this.lookYaw = this.lookPitch = 0;
    }
  }

  private releaseLock(): void {
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
    this.locked = false;
    this.mouseDown = false;
    this.lookYaw = this.lookPitch = 0;
  }

  /** Is the mouse aim a bounded glance (tour shots, glides, the stage hold) rather than a real turn? */
  private glancing(): boolean {
    return this.mode === TRANS || this.tour === "stage" || this.tour === "touring";
  }

  /** Apply the mouse aim for this frame (only while the pointer is locked), lightly smoothed. */
  private tickLook(dt: number): void {
    if (this.mobile) return;
    const k = 1 - Math.exp(-dt * MOUSE_SMOOTH);
    const dy = this.lookYaw * k;
    const dp = this.lookPitch * k;
    this.lookYaw -= dy;
    this.lookPitch -= dp;
    if (this.glancing()) {
      if (this.glanceReturn > 0) {
        const f = Math.max(this.glanceReturn - dt, 0) / this.glanceReturn;
        this.glanceYaw *= f;
        this.glancePitch *= f;
        this.glanceReturn = Math.max(this.glanceReturn - dt, 0);
      }
      this.glanceYaw = clamp(this.glanceYaw + dy, -GLANCE_YAW, GLANCE_YAW);
      this.glancePitch = clamp(this.glancePitch + dp, -GLANCE_PITCH, GLANCE_PITCH);
    } else {
      this.glanceReturn = 0;
      if (this.glanceYaw !== 0 || this.glancePitch !== 0) {
        /* the tour was taken over: keep what is on screen as the player's own aim */
        this.player.look(this.glanceYaw, this.glancePitch);
        this.glanceYaw = this.glancePitch = 0;
      }
      if (this.mode === PLAY) {
        this.player.look(dy, dp);
        this.playerState();
      }
    }
  }

  /** A tap or click at (x, y) CSS px on the canvas: if it lands on the gallery wall, go to the exhibit there. */
  private tap(x: number, y: number): void {
    const r = this.canvas.getBoundingClientRect();
    const p = this.pose;
    const yaw = p.yaw * RAD;
    const pitch = p.pitch * RAD;
    const tv = Math.tan(p.fov * 0.5 * RAD);
    const nx = ((x / Math.max(r.width, 1)) * 2 - 1) * tv * (r.width / Math.max(r.height, 1));
    const ny = (1 - (y / Math.max(r.height, 1)) * 2) * tv;
    /* forward, right and up of a camera turned yaw about y, then pitch about its own x */
    const fx = -Math.sin(yaw) * Math.cos(pitch);
    const fy = Math.sin(pitch);
    const fz = -Math.cos(yaw) * Math.cos(pitch);
    const dx = fx + Math.cos(yaw) * nx + Math.sin(yaw) * Math.sin(pitch) * ny;
    const dy = fy + Math.cos(pitch) * ny;
    const dz = fz - Math.sin(yaw) * nx + Math.cos(yaw) * Math.sin(pitch) * ny;
    if (Math.abs(dx) < 0.001) return;
    const t = (WALL_X - p.x) / dx;
    if (t <= 0) return;
    const hy = p.y + dy * t;
    if (hy < 0 || hy > 7) return;
    const b = bayAt(this.plan, p.z + dz * t);
    if (b >= 0) this.go(b + 1, false);
  }

  /* ---------------------------------------------------------------- input */

  private onKeyDown = (e: KeyboardEvent): void => {
    if (this.shot >= 0 || e.altKey || e.ctrlKey || e.metaKey) return;
    const walkKey = ["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "ShiftLeft", "ShiftRight"].includes(e.code);
    if (this.free) {
      if (walkKey) {
        this.keys.add(e.code);
        if (!e.code.startsWith("Shift")) e.preventDefault();
      }
    } else if (!e.repeat && this.started) {
      if (["ArrowDown", "ArrowRight", "KeyS", "KeyD", "PageDown", "Space"].includes(e.code)) {
        this.step(1);
        e.preventDefault();
      } else if (["ArrowUp", "ArrowLeft", "KeyW", "KeyA", "PageUp"].includes(e.code)) {
        this.step(-1);
        e.preventDefault();
      }
    } else if (walkKey && !e.code.startsWith("Shift")) {
      /* a held key repeating: still not the page's to scroll with */
      e.preventDefault();
    }
    if (e.code === "Home" && !e.repeat) {
      this.go(this.n + 1, false);
      e.preventDefault();
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private onBlur = (): void => {
    this.keys.clear();
    this.mouseDown = false;
    this.captureClick = false;
    this.lookYaw = this.lookPitch = 0;
    this.pressId = -1;
  };

  private onLeave = (): void => {
    this.mouseDown = false;
    this.captureClick = false;
  };

  private at(e: PointerEvent): { x: number; y: number } {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private onPointerDown = (e: PointerEvent): void => {
    if (this.shot >= 0 || !this.started) return;
    if (!this.free) {
      /* scrolling: a short press that hardly moves flies to the exhibit under it */
      if (e.pointerType === "mouse" && e.button !== 0) return;
      const p = this.at(e);
      this.pressX = p.x;
      this.pressY = p.y;
      this.pressMs = performance.now();
      this.pressMoved = false;
      this.pressId = e.pointerId;
      return;
    }
    if (this.mobile || e.pointerType !== "mouse" || e.button !== 0) return;
    if (!this.locked) {
      /* this click asks for the lock (the request rides on the click's gesture) and is not also a click on an exhibit */
      this.captureClick = true;
      try {
        const asked = this.canvas.requestPointerLock() as Promise<void> | undefined;
        asked?.catch?.(() => {});
      } catch {
        /* refused: the next click asks again */
      }
      return;
    }
    this.mouseDown = true;
    this.mouseMs = performance.now();
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (!this.free) {
      if (e.pointerId !== this.pressId) return;
      const p = this.at(e);
      if (Math.hypot(p.x - this.pressX, p.y - this.pressY) > TAP_SLOP) this.pressMoved = true;
      return;
    }
    if (!this.locked) return;
    if (Math.abs(e.movementX) > MOUSE_SPIKE || Math.abs(e.movementY) > MOUSE_SPIKE) return;
    /* the usual game direction: right turns right (yaw falls), up looks up */
    this.lookYaw -= e.movementX * MOUSE_DEG_PER_PX;
    this.lookPitch -= e.movementY * MOUSE_DEG_PER_PX;
  };

  private onPointerUp = (e: PointerEvent): void => {
    if (!this.free) {
      if (e.pointerId !== this.pressId) return;
      this.pressId = -1;
      const p = this.at(e);
      if (Math.hypot(p.x - this.pressX, p.y - this.pressY) > TAP_SLOP) this.pressMoved = true;
      if (!this.pressMoved && performance.now() - this.pressMs < TAP_MS && this.mode !== TRANS) this.tap(p.x, p.y);
      return;
    }
    if (this.captureClick) {
      this.captureClick = false;
      return;
    }
    if (this.mouseDown) {
      this.mouseDown = false;
      if (performance.now() - this.mouseMs < 500 && this.mode === PLAY) {
        const r = this.canvas.getBoundingClientRect();
        this.tap(r.width / 2, r.height / 2);
      }
    }
  };
}
