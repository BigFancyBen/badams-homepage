/**
 * Touch controls for free roam on phones, a port of museum/scripts/touch_controls.gd. A thumbstick
 * appears where a finger lands in the left part of the screen (above the page's bottom sheet), and
 * a finger anywhere else drags to look (right turns right, up looks up). Each finger is tracked by
 * its identifier, so stick and look work at once. A short, still touch is reported as a tap.
 * Drawn as thin white strokes with a red knob, in an SVG laid over the canvas.
 */

const STICK_R = 56;
const ZONE_FRAC = 0.45;
const DEADZONE = 0.12;
const SLOP = 8;
const TAP_SLOP = 14;
const TAP_MS = 500;
const LOOK_DEG_PER_PX = 0.22;
const RED = "255,41,41";
const NS = "http://www.w3.org/2000/svg";

interface Finger {
  role: "stick" | "look";
  sx: number;
  sy: number;
  x: number;
  y: number;
  ms: number;
  moved: boolean;
}

export class TouchControls {
  enabled = false;
  /** CSS px the page's bottom sheet and buttons cover. */
  inset = 0;
  /** x strafe right, y forward, -1..1. */
  moveX = 0;
  moveY = 0;
  private fingers = new Map<number, Finger>();
  private stickId = -1;
  private lookId = -1;
  private ox = 0;
  private oy = 0;
  private kx = 0;
  private ky = 0;
  private lookYaw = 0;
  private lookPitch = 0;
  private used = false;
  private svg: SVGSVGElement;
  private ring: SVGCircleElement;
  private inner: SVGCircleElement;
  private knob: SVGCircleElement;
  private dot: SVGCircleElement;
  private ticks: SVGLineElement[] = [];

  constructor(
    private canvas: HTMLCanvasElement,
    private onTap: (x: number, y: number) => void,
  ) {
    this.svg = document.createElementNS(NS, "svg");
    this.svg.setAttribute("aria-hidden", "true");
    Object.assign(this.svg.style, { position: "absolute", inset: "0", width: "100%", height: "100%", pointerEvents: "none", display: "none" });
    const circle = () => {
      const c = document.createElementNS(NS, "circle");
      c.setAttribute("fill", "none");
      this.svg.appendChild(c);
      return c;
    };
    this.ring = circle();
    this.inner = circle();
    for (let i = 0; i < 4; i++) {
      const l = document.createElementNS(NS, "line");
      l.setAttribute("stroke", "rgba(255,255,255,0.5)");
      l.setAttribute("stroke-width", "1.5");
      this.svg.appendChild(l);
      this.ticks.push(l);
    }
    this.knob = circle();
    this.dot = circle();
    canvas.parentElement?.insertBefore(this.svg, canvas.nextSibling);
    canvas.addEventListener("touchstart", this.onStart, { passive: true });
    canvas.addEventListener("touchmove", this.onMove, { passive: true });
    canvas.addEventListener("touchend", this.onEnd, { passive: true });
    canvas.addEventListener("touchcancel", this.onCancel, { passive: true });
  }

  /** The look since the last call, degrees: yaw (positive turns left) and pitch (positive up). */
  consumeLook(out: { yaw: number; pitch: number }): void {
    out.yaw = this.lookYaw;
    out.pitch = this.lookPitch;
    this.lookYaw = this.lookPitch = 0;
  }

  /** Drop every finger. */
  reset(): void {
    this.fingers.clear();
    this.stickId = this.lookId = -1;
    this.moveX = this.moveY = 0;
    this.lookYaw = this.lookPitch = 0;
  }

  private size(): { w: number; h: number; left: number; top: number } {
    const r = this.canvas.getBoundingClientRect();
    return { w: r.width, h: r.height, left: r.left, top: r.top };
  }

  private onStart = (e: TouchEvent): void => {
    if (!this.enabled) return;
    const s = this.size();
    const zoneBottom = s.h - this.inset;
    for (const t of Array.from(e.changedTouches)) {
      const x = t.clientX - s.left;
      const y = t.clientY - s.top;
      let role: Finger["role"];
      if (this.stickId === -1 && x < s.w * ZONE_FRAC && y < zoneBottom) {
        role = "stick";
        this.stickId = t.identifier;
        this.ox = Math.min(Math.max(x, STICK_R + 8), s.w - STICK_R - 8);
        this.oy = Math.min(y, zoneBottom - STICK_R - 6);
        this.applyStick(x, y);
      } else if (this.lookId === -1) {
        role = "look";
        this.lookId = t.identifier;
      } else {
        continue;
      }
      this.fingers.set(t.identifier, { role, sx: x, sy: y, x, y, ms: performance.now(), moved: false });
    }
  };

  private onMove = (e: TouchEvent): void => {
    if (!this.enabled) return;
    const s = this.size();
    for (const t of Array.from(e.changedTouches)) {
      const f = this.fingers.get(t.identifier);
      if (!f) continue;
      const x = t.clientX - s.left;
      const y = t.clientY - s.top;
      const dx = x - f.x;
      const dy = y - f.y;
      f.x = x;
      f.y = y;
      if (!f.moved && Math.hypot(x - f.sx, y - f.sy) > SLOP) f.moved = true;
      if (f.role === "stick") {
        this.applyStick(x, y);
        if (f.moved) this.used = true;
      } else if (f.moved) {
        /* as in mobile shooters: drag right turns right (yaw falls), drag up looks up */
        this.lookYaw -= dx * LOOK_DEG_PER_PX;
        this.lookPitch -= dy * LOOK_DEG_PER_PX;
      }
    }
  };

  private release(e: TouchEvent, cancelled: boolean): void {
    const s = this.size();
    for (const t of Array.from(e.changedTouches)) {
      const f = this.fingers.get(t.identifier);
      if (!f) continue;
      this.fingers.delete(t.identifier);
      if (t.identifier === this.stickId) {
        this.stickId = -1;
        this.moveX = this.moveY = 0;
      }
      if (t.identifier === this.lookId) this.lookId = -1;
      if (cancelled || !this.enabled) continue;
      const x = t.clientX - s.left;
      const y = t.clientY - s.top;
      if (performance.now() - f.ms < TAP_MS && Math.hypot(x - f.sx, y - f.sy) < TAP_SLOP) this.onTap(x, y);
    }
  }
  private onEnd = (e: TouchEvent): void => this.release(e, false);
  private onCancel = (e: TouchEvent): void => this.release(e, true);

  private applyStick(x: number, y: number): void {
    let dx = x - this.ox;
    let dy = y - this.oy;
    const l = Math.hypot(dx, dy);
    if (l > STICK_R) {
      dx *= STICK_R / l;
      dy *= STICK_R / l;
    }
    this.kx = this.ox + dx;
    this.ky = this.oy + dy;
    const v = Math.min(l, STICK_R) / STICK_R;
    if (v < DEADZONE) {
      this.moveX = this.moveY = 0;
      return;
    }
    /* rescaled past the deadzone so it ramps from zero */
    const k = (v - DEADZONE) / (1 - DEADZONE) / Math.max(Math.hypot(dx, dy), 1e-6);
    this.moveX = dx * k;
    this.moveY = -dy * k;
  }

  /** Redraw; call every frame. */
  paint(): void {
    this.svg.style.display = this.enabled ? "block" : "none";
    if (!this.enabled) return;
    const set = (c: SVGCircleElement, x: number, y: number, r: number, stroke: string, w: number) => {
      c.setAttribute("cx", x.toFixed(1));
      c.setAttribute("cy", y.toFixed(1));
      c.setAttribute("r", r.toFixed(1));
      c.setAttribute("stroke", stroke);
      c.setAttribute("stroke-width", String(w));
    };
    const hide = (el: SVGElement) => el.setAttribute("stroke", "none");
    const r = STICK_R;
    if (this.stickId === -1) {
      this.ticks.forEach(hide);
      hide(this.inner);
      this.dot.setAttribute("fill", "none");
      if (this.used) {
        hide(this.ring);
        hide(this.knob);
        return;
      }
      /* where the stick will be, until it has been used once */
      const s = this.size();
      const cx = Math.max(s.w * 0.2, r + 10);
      const cy = Math.max(s.h - this.inset - r - 28, s.h * 0.3);
      set(this.ring, cx, cy, r, "rgba(255,255,255,0.16)", 1.5);
      set(this.knob, cx, cy, r * 0.36, `rgba(${RED},0.3)`, 1.5);
      return;
    }
    set(this.ring, this.ox, this.oy, r, "rgba(255,255,255,0.38)", 1.5);
    set(this.inner, this.ox, this.oy, r * 0.5, "rgba(255,255,255,0.14)", 1.5);
    this.ticks.forEach((l, i) => {
      const dx = Math.cos((i * Math.PI) / 2);
      const dy = Math.sin((i * Math.PI) / 2);
      l.setAttribute("stroke", "rgba(255,255,255,0.5)");
      l.setAttribute("x1", (this.ox + dx * r * 0.86).toFixed(1));
      l.setAttribute("y1", (this.oy + dy * r * 0.86).toFixed(1));
      l.setAttribute("x2", (this.ox + dx * r).toFixed(1));
      l.setAttribute("y2", (this.oy + dy * r).toFixed(1));
    });
    set(this.knob, this.kx, this.ky, r * 0.36, `rgba(${RED},0.9)`, 2.4);
    set(this.dot, this.kx, this.ky, 2.5, "none", 0);
    this.dot.setAttribute("fill", `rgba(${RED},0.85)`);
  }

  dispose(): void {
    this.canvas.removeEventListener("touchstart", this.onStart);
    this.canvas.removeEventListener("touchmove", this.onMove);
    this.canvas.removeEventListener("touchend", this.onEnd);
    this.canvas.removeEventListener("touchcancel", this.onCancel);
    this.svg.remove();
  }
}
