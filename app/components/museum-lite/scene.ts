import { AgXToneMapping, PerspectiveCamera, Scene, WebGLRenderer } from "three";
import type { MuseumBridge } from "../museum/museumBridge";
import type { Song } from "../museum/songs";
import { clamp, makeBeat, refreshBeat } from "./beat";
import { Fixtures } from "./fixtures";
import { buildHall, PictureLoader } from "./hall";
import { HALL_Z0, planWall } from "./hallPlan";
import { makeLite, Materials } from "./materials";
import { Post } from "./post";
import { BayShow } from "./show";
import { Signage } from "./signage";
import { Ball } from "./ball";
import type { SizedExhibit } from "./exhibits";
import { Dj } from "./dj";
import { Solids } from "./solids";
import { ExhibitVideo } from "./video";
import { Stage } from "./stage";
import { Tour } from "./tour";

/**
 * The museum's scene: the hall of museum/scripts/ (the Godot project it was first built in) on
 * three.js. It answers `window.museumBridge` as that scene did, which is how the page around it
 * (the overlay, the details panel, the menu, the music) talks to it. This module and everything it
 * imports load with a dynamic import, so three.js is in no route's bundle until a museum starts.
 */

/** Phones draw at most this many pixels (main.gd MAX_PIXELS): past it the frame is fill-rate bound. */
const MOBILE_MAX_PIXELS = 1_400_000;
/** The share of the loading bar the scene's build takes; compiling the shaders is the rest (main.gd). */
const BUILD_SHARE = 0.35;

export interface LiteStats {
  /** ms from navigation start to the first frame having been drawn. */
  firstFrameMs: number;
  /** ms the first draw took: what shader compilation is left after the warm-up. */
  firstDrawMs: number;
  /** ms from navigation start to the surface scans being on the GPU. */
  texturesMs: number;
  /** ms spent building the scene (geometry, materials) before the first draw. */
  buildMs: number;
  /** ms the shader warm-up took. */
  compileMs: number;
  frames: number;
  /** The last 240 frame intervals, ms. */
  intervals: number[];
  /** Main-thread ms each of those frames took: working out the show and issuing the draw calls (and, with `waitForGpu`, the GPU drawing them). */
  cpu: number[];
  drawCalls: number;
  triangles: number;
  /** Beam, pool, flare and laser instances drawn in the last frame. */
  instances: number;
  /** Tour position: 0 the stage, 1..n the exhibits, n+1 the end. */
  stop: number;
  width: number;
  height: number;
  /** Every image asked for so far. */
  imageUrls: string[];
  /** Pictures on the GPU, of `pictures`. */
  picturesLoaded: number;
  pictures: number;
}

export interface LiteOptions {
  canvas: HTMLCanvasElement;
  /** What hangs in the hall, in walking order (exhibits.ts). */
  exhibits: SizedExhibit[];
  /** This visit's song (it can change: the menu picks another). */
  song: () => Song;
  /** Seconds into the song's loop: the page's SongClock. */
  time: () => number;
  /** The page's side of the conversation, or null to run without a page around it. */
  bridge: MuseumBridge | null;
  mobile: boolean;
  /** Hold the song here (seconds) instead of following the clock: for screenshots and measurements. */
  fixedTime?: number;
  /** Hold this tour position (0 the stage) with no input: for screenshots and measurements. */
  shot?: number;
  maxPixelRatio: number;
  /** Draw nothing at all while the page says the scene is out of sight (the default is a trickle of frames). */
  sleepHidden?: boolean;
  /** Wait for the GPU at the end of every frame, so `cpu` is the whole cost of a frame. For measuring only: it stalls the page. */
  waitForGpu?: boolean;
}

export interface LiteHandle {
  dispose(): void;
  stats: LiteStats;
}

export function createMuseumLite(opts: LiteOptions): LiteHandle {
  const t0 = performance.now();
  const { canvas, mobile, bridge, exhibits } = opts;
  const renderer = new WebGLRenderer({ canvas, antialias: false, alpha: false, stencil: false, powerPreference: "high-performance" });
  renderer.toneMapping = AgXToneMapping;
  renderer.toneMappingExposure = 1.3;
  /* alpha 0 everywhere but the pictures: post.ts reads it */
  renderer.setClearColor(0x010101, 0);
  renderer.info.autoReset = false;
  const post = Post.supported(renderer) ? new Post(renderer, mobile) : null;
  const anisotropy = Math.min(mobile ? 4 : 8, renderer.capabilities.getMaxAnisotropy());

  const plan = planWall(exhibits.map((x) => x.images.map((p) => p.w / p.h)));
  const scene = new Scene();
  const camera = new PerspectiveCamera(60, 1, 0.1, 220);
  camera.rotation.order = "YXZ";
  const lite = makeLite();
  const mats = new Materials(lite, mobile, anisotropy);
  const solids = new Solids();
  const hall = buildHall(scene, mats, solids, plan, exhibits.map((x) => x.images.map((p) => p.src)));
  const ids = exhibits.map((x) => x.id);
  const signs = new Signage(scene, mats, solids, plan, exhibits.map((x) => x.title), mobile);
  const stage = new Stage(scene, solids, mobile);
  const ball = new Ball(scene, solids, mobile);
  stage.addScreen(ball.material);
  const dj = new Dj(scene, lite, solids, stage.djTop, stage.djZ);
  scene.add(solids.build(lite));
  const fx = new Fixtures(scene, mobile);
  fx.zEnd = HALL_Z0;
  const show = new BayShow(plan, hall.bays, lite);
  const tour = new Tour({ canvas, plan, ids, bridge, mobile, shot: opts.shot });
  /* the scans every surface wears: the hall is not shown until they are in */
  const scans = mats.settled();
  const pictures = new PictureLoader(mats, hall.pictures);
  const video = new ExhibitVideo(hall.bays, exhibits.map((x) => x.video), Boolean(bridge?.reducedMotion()) || opts.fixedTime !== undefined);

  const stats: LiteStats = {
    firstFrameMs: 0,
    firstDrawMs: 0,
    texturesMs: 0,
    buildMs: performance.now() - t0,
    compileMs: 0,
    frames: 0,
    intervals: [],
    cpu: [],
    drawCalls: 0,
    triangles: 0,
    instances: 0,
    stop: 0,
    width: 0,
    height: 0,
    imageUrls: mats.urls,
    picturesLoaded: 0,
    pictures: hall.pictures.length,
  };

  let cssH = 1;
  const resize = () => {
    const w = Math.max(1, canvas.clientWidth);
    const h = Math.max(1, canvas.clientHeight);
    cssH = h;
    let ratio = Math.min(window.devicePixelRatio || 1, opts.maxPixelRatio);
    if (mobile) ratio = Math.min(ratio, Math.sqrt(MOBILE_MAX_PIXELS / (w * h)));
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    stats.width = renderer.domElement.width;
    stats.height = renderer.domElement.height;
    post?.setSize(stats.width, stats.height);
  };
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();

  /* ---- the frame */
  const beat = makeBeat();
  const pixel = new Uint8Array(4);
  let last = performance.now();
  let raf = 0;
  let disposed = false;
  let hiddenAt = 0;
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    /* off screen or in a hidden tab: a trickle of frames (clock.gd `poll_visible`) */
    if (bridge && stats.frames > 0 && !bridge.visible()) {
      if (opts.sleepHidden || now - hiddenAt < 250) return;
      hiddenAt = now;
    }
    const began = performance.now();
    const dt = Math.min((now - last) / 1000, 0.1);
    if (stats.frames > 0) {
      stats.intervals.push(now - last);
      if (stats.intervals.length > 240) stats.intervals.shift();
    }
    last = now;
    const song = opts.song();
    refreshBeat(beat, song, opts.fixedTime ?? opts.time(), dt);

    tour.update(dt, camera.aspect, beat.bar, song.bars, cssH);
    const pose = tour.pose;
    camera.position.set(pose.x, pose.y, pose.z);
    camera.rotation.set((pose.pitch * Math.PI) / 180, (pose.yaw * Math.PI) / 180, 0);
    if (camera.fov !== pose.fov) {
      camera.fov = pose.fov;
      camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld();
    const focus = tour.focusBay;
    stats.stop = tour.stop;
    pictures.update(tour.aheadZ, dt);
    video.update(focus, dt, !bridge || Boolean(bridge.visible()));
    stats.picturesLoaded = pictures.loaded;

    /* a laser's core is two pixels wide however far away it is */
    fx.begin(camera, beat.t, (4 * Math.tan((pose.fov * Math.PI) / 360)) / stats.height);
    show.update(beat, fx, focus);
    stage.update(beat, fx, pose.x, pose.y, pose.z, plan, focus);
    ball.update(beat, fx, stage.level);
    dj.update(beat, song);
    signs.update(beat, fx, tour.aheadZ, dt);
    stats.instances = fx.flush();
    /* strobes and blinders near the camera light the room (fixtures.gd FLASH_COLOR) */
    const flash = clamp(fx.flashLevel, 0, 1) * 2.4;
    lite.ltOmniPos.value.set(pose.x, pose.y + 1.2, pose.z, 17);
    lite.ltOmniCol.value.set(flash, 0.3 * flash, 0.26 * flash, 1.3);

    const drawStart = stats.frames === 0 ? performance.now() : 0;
    renderer.info.reset();
    if (post) post.render(scene, camera, now / 1000, tour.fade);
    else {
      renderer.render(scene, camera);
      canvas.style.filter = tour.fade > 0 ? `brightness(${(1 - tour.fade).toFixed(3)})` : "";
    }
    if (stats.frames === 0 || opts.waitForGpu) {
      /* reading a pixel back waits for the GPU, so this is when the frame really exists */
      const gl = renderer.getContext();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    }
    if (stats.frames === 0) {
      stats.firstDrawMs = performance.now() - drawStart;
      stats.firstFrameMs = performance.now();
      bridge?.onBuildProgress(1);
      bridge?.onReady();
      tour.start();
    }
    stats.frames++;
    stats.cpu.push(performance.now() - began);
    if (stats.cpu.length > 240) stats.cpu.shift();
    stats.drawCalls = renderer.info.render.calls;
    stats.triangles = renderer.info.render.triangles;
  };

  /* Compile every shader before the first frame is shown (in parallel where the browser can), and
     have the surface scans in, so the hall appears whole and does not hitch on its first move. */
  bridge?.onBuildProgress(BUILD_SHARE);
  const compileStart = performance.now();
  const warm = (post ? post.warm(scene, camera) : renderer.compileAsync(scene, camera)).catch(() => undefined);
  scans.then(() => {
    stats.texturesMs = performance.now();
    bridge?.onBuildProgress(BUILD_SHARE + (1 - BUILD_SHARE) * 0.5);
  });
  Promise.all([warm, scans]).then(() => {
    if (disposed) return;
    stats.compileMs = performance.now() - compileStart;
    bridge?.onBuildProgress(0.95);
    last = performance.now();
    raf = requestAnimationFrame(frame);
  });

  return {
    stats,
    dispose() {
      disposed = true;
      cancelAnimationFrame(raf);
      observer.disconnect();
      tour.dispose();
      video.dispose();
      scene.traverse((o) => {
        const mesh = o as { geometry?: { dispose(): void }; material?: { dispose(): void } };
        mesh.geometry?.dispose();
        mesh.material?.dispose();
      });
      signs.dispose();
      mats.dispose();
      post?.dispose();
      renderer.dispose();
    },
  };
}
