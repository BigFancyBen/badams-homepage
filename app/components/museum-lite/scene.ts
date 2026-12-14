import { AgXToneMapping, PerspectiveCamera, Scene, WebGLRenderer } from "three";
import exhibits from "../../../museum/exhibits.json";
import type { Song } from "../museum/songs";
import { clamp, makeBeat, refreshBeat } from "./beat";
import { Fixtures } from "./fixtures";
import { buildHall, makeLite, Solids } from "./hall";
import { planWall, poseAt, stops, type Pose } from "./hallPlan";
import { Post } from "./post";
import { BayShow } from "./show";
import { Stage } from "./stage";

/**
 * The three.js side of /museum-lite: a slice of the Godot museum hall (museum/scripts/) rebuilt
 * as a feasibility spike. This module and everything it imports load with a dynamic import, so
 * three.js is in no other route's bundle.
 */

/** How many exhibits the slice hangs, from the stage end of museum/exhibits.json. */
const EXHIBIT_COUNT = 4;
/** CSS px of wheel or swipe that moves one stop along the hall. */
const PX_PER_STOP = 600;
/** After this long with no wheel or finger, the camera settles on the nearest stop. */
const SETTLE_MS = 180;

export interface LiteStats {
  /** ms from navigation start to the first frame having been drawn. */
  firstFrameMs: number;
  /** ms the first draw took: mostly shader compilation. */
  firstDrawMs: number;
  /** ms from navigation start to every picture and surface scan being on screen. */
  texturesMs: number;
  /** ms spent building the scene (geometry, materials) before the first draw. */
  buildMs: number;
  frames: number;
  /** The last 240 frame intervals, ms. */
  intervals: number[];
  /** Main-thread ms each of those frames took: working out the show and issuing the draw calls (and, with `waitForGpu`, the GPU drawing them). */
  cpu: number[];
  drawCalls: number;
  triangles: number;
  /** Beam, pool, flare and laser instances drawn in the last frame. */
  instances: number;
  stop: number;
  width: number;
  height: number;
  imageUrls: string[];
}

export interface LiteOptions {
  canvas: HTMLCanvasElement;
  song: Song;
  /** Seconds into the song's loop: the page's SongClock. */
  time: () => number;
  mobile: boolean;
  reducedMotion: boolean;
  /** Hold the song here (seconds) instead of following the clock: for screenshots and measurements. */
  fixedTime?: number;
  /** Start at this stop (0 the stage). */
  startStop?: number;
  maxPixelRatio: number;
  /** Wait for the GPU at the end of every frame, so `cpu` is the whole cost of a frame. For measuring only: it stalls the page. */
  waitForGpu?: boolean;
}

export interface LiteHandle {
  /** Move one stop toward the entrance (1) or the stage (-1). */
  step(dir: 1 | -1): void;
  dispose(): void;
  stats: LiteStats;
}

export function createMuseumLite(opts: LiteOptions): LiteHandle {
  const t0 = performance.now();
  const { canvas, song, mobile } = opts;
  const renderer = new WebGLRenderer({ canvas, antialias: false, alpha: false, stencil: false, powerPreference: "high-performance" });
  renderer.toneMapping = AgXToneMapping;
  renderer.toneMappingExposure = 1.3;
  /* alpha 0 everywhere but the pictures: post.ts reads it */
  renderer.setClearColor(0x010101, 0);
  renderer.info.autoReset = false;
  const post = Post.supported(renderer) ? new Post(renderer, mobile) : null;
  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  const shown = exhibits.slice(0, EXHIBIT_COUNT);
  const plan = planWall(shown.map((x) => x.sizes.map(([w, h]) => w / h)));
  const scene = new Scene();
  const camera = new PerspectiveCamera(60, 1, 0.1, 220);
  camera.rotation.order = "YXZ";
  const lite = makeLite();
  const solids = new Solids();
  const hall = buildHall(scene, solids, lite, plan, shown.map((x) => x.images), anisotropy);
  const stage = new Stage(scene, solids, mobile);
  scene.add(solids.build(lite));
  const fx = new Fixtures(scene, mobile);
  fx.zEnd = plan.zEnd;
  const show = new BayShow(plan, hall.bays, lite);

  const stats: LiteStats = {
    firstFrameMs: 0,
    firstDrawMs: 0,
    texturesMs: 0,
    buildMs: performance.now() - t0,
    frames: 0,
    intervals: [],
    cpu: [],
    drawCalls: 0,
    triangles: 0,
    instances: 0,
    stop: 0,
    width: 0,
    height: 0,
    imageUrls: hall.urls,
  };
  hall.loaded.then(() => {
    /* one more frame has to draw them */
    requestAnimationFrame(() => (stats.texturesMs = performance.now()));
  });

  /* ---- the camera: a position along the tour, eased toward where the visitor scrolled it */
  let poses: Pose[] = [];
  const lastStop = plan.bays.length + 1;
  let target = clamp(opts.startStop ?? 0, 0, lastStop);
  let u = target;
  let inputAt = -Infinity;
  let dragging = false;
  const pose: Pose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, fov: 60 };

  const resize = () => {
    const w = Math.max(1, canvas.clientWidth);
    const h = Math.max(1, canvas.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, opts.maxPixelRatio));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    poses = stops(plan, camera.aspect);
    stats.width = renderer.domElement.width;
    stats.height = renderer.domElement.height;
    post?.setSize(stats.width, stats.height);
  };
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();

  const scrollBy = (px: number) => {
    target = clamp(target + px / PX_PER_STOP, 0, lastStop);
    inputAt = performance.now();
  };
  const step = (dir: 1 | -1) => {
    target = clamp(Math.round(target) + dir, 0, lastStop);
    inputAt = -Infinity;
  };
  const onWheel = (e: WheelEvent) => {
    /* pinch-zoom on a trackpad arrives as ctrl+wheel: leave it to the browser */
    if (e.ctrlKey) return;
    e.preventDefault();
    scrollBy(e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * window.innerHeight : e.deltaY);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const forward = ["ArrowDown", "ArrowRight", "PageDown", " ", "s", "d"].includes(e.key);
    const back = ["ArrowUp", "ArrowLeft", "PageUp", "w", "a"].includes(e.key);
    if (e.key === "Home") target = 0;
    else if (e.key === "End") target = lastStop;
    else if (forward) step(1);
    else if (back) step(-1);
    else return;
    e.preventDefault();
  };
  let lastY = 0;
  const onDown = (e: PointerEvent) => {
    dragging = true;
    lastY = e.clientY;
    canvas.setPointerCapture(e.pointerId);
  };
  const onMove = (e: PointerEvent) => {
    if (!dragging) return;
    /* a finger moving up moves on down the hall, as a page would scroll */
    scrollBy((lastY - e.clientY) * 2);
    lastY = e.clientY;
  };
  const onUp = () => {
    dragging = false;
  };
  canvas.addEventListener("wheel", onWheel, { passive: false });
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointercancel", onUp);
  window.addEventListener("keydown", onKey);

  /* ---- the frame */
  const beat = makeBeat();
  const pixel = new Uint8Array(4);
  let last = performance.now();
  let raf = 0;
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    const began = performance.now();
    const dt = Math.min((now - last) / 1000, 0.1);
    if (stats.frames > 0) {
      stats.intervals.push(now - last);
      if (stats.intervals.length > 240) stats.intervals.shift();
    }
    last = now;
    refreshBeat(beat, song, opts.fixedTime ?? opts.time(), dt);

    if (!dragging && now - inputAt > SETTLE_MS) target = Math.round(target);
    u += (target - u) * (1 - Math.exp(-dt * (opts.reducedMotion ? 30 : 4.5)));
    if (Math.abs(target - u) < 0.0005) u = target;
    poseAt(poses, u, pose);
    camera.position.set(pose.x, pose.y, pose.z);
    camera.rotation.set((pose.pitch * Math.PI) / 180, (pose.yaw * Math.PI) / 180, 0);
    if (camera.fov !== pose.fov) {
      camera.fov = pose.fov;
      camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld();
    const near = Math.round(u);
    const focus = near >= 1 && near <= plan.bays.length && Math.abs(u - near) < 0.35 ? near - 1 : -1;
    stats.stop = near;

    /* a laser's core is two pixels wide however far away it is */
    fx.begin(camera, beat.t, (4 * Math.tan((pose.fov * Math.PI) / 360)) / stats.height);
    show.update(beat, fx, focus);
    stage.update(beat, fx, pose.x, pose.y, pose.z, plan, focus);
    stats.instances = fx.flush();
    /* strobes and blinders near the camera light the room (fixtures.gd FLASH_COLOR) */
    const flash = clamp(fx.flashLevel, 0, 1) * 2.4;
    lite.ltOmniPos.value.set(pose.x, pose.y + 1.2, pose.z, 17);
    lite.ltOmniCol.value.set(flash, 0.3 * flash, 0.26 * flash, 1.3);

    const drawStart = stats.frames === 0 ? performance.now() : 0;
    renderer.info.reset();
    if (post) post.render(scene, camera, now / 1000);
    else renderer.render(scene, camera);
    if (stats.frames === 0 || opts.waitForGpu) {
      /* reading a pixel back waits for the GPU, so this is when the frame really exists */
      const gl = renderer.getContext();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    }
    if (stats.frames === 0) {
      stats.firstDrawMs = performance.now() - drawStart;
      stats.firstFrameMs = performance.now();
    }
    stats.frames++;
    stats.cpu.push(performance.now() - began);
    if (stats.cpu.length > 240) stats.cpu.shift();
    stats.drawCalls = renderer.info.render.calls;
    stats.triangles = renderer.info.render.triangles;
  };
  raf = requestAnimationFrame(frame);

  return {
    step,
    stats,
    dispose() {
      cancelAnimationFrame(raf);
      observer.disconnect();
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onUp);
      window.removeEventListener("keydown", onKey);
      scene.traverse((o) => {
        const mesh = o as { geometry?: { dispose(): void }; material?: { dispose(): void; map?: { dispose(): void } | null } };
        mesh.geometry?.dispose();
        mesh.material?.map?.dispose();
        mesh.material?.dispose();
      });
      post?.dispose();
      renderer.dispose();
    },
  };
}
