"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { installMuseumBridge, type BridgeHandle, type MuseumCommand, type TourState } from "../museum/museumBridge";
import { MuseumOverlay } from "../museum/MuseumOverlay";
import { MuteButton, type AimPrompt } from "../museum/MuteButton";
import { Poster, type PosterStatus } from "../museum/Poster";
import { attachScrollInput, type ScrollInput } from "../museum/scrollInput";
import { getSongClock } from "../museum/songClock";
import { chooseSong, dropLeadIn, getSong, pickSong, SONGS } from "../museum/songs";
import type { LiteHandle, LiteStats } from "./scene";

declare global {
  interface Window {
    /** The scene's measurements, for the Playwright timing scripts. */
    museumLite?: LiteStats;
  }
}

/* The scene opens on the build: the first drop lands this many seconds after it appears (as /museum). */
const DROP_LEAD_SECONDS = 8.5;

function hasWebGL2(): boolean {
  try {
    return !!document.createElement("canvas").getContext("webgl2");
  } catch {
    return false;
  }
}

/**
 * The museum drawn with three.js (scene.ts) instead of the Godot export, under the same page: the
 * overlay, details panel, menu and music are /museum's own components, and the scene answers the
 * same bridge the Godot scene does. There is no engine to download, so the scene starts as the
 * page opens and the poster is up only while the shaders compile.
 *
 * Query parameters, for measuring: `song` picks the song by id, `t` holds it at that many seconds, `stop` holds that tour
 * position with no page controls, `dpr` caps the pixel ratio, `tier=mobile|desktop` forces the
 * quality tier, `gpu` waits for the GPU every frame (so the frame times in `window.museumLite`
 * include it).
 */
export function MuseumLite() {
  const [failDetail, setFailDetail] = useState("");
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const bridgeRef = useRef<BridgeHandle | null>(null);
  const [status, setStatus] = useState<PosterStatus>("loading");
  const [progress, setProgress] = useState(0);
  const readyRef = useRef(false);
  const [focusId, setFocusId] = useState("");
  const [tour, setTour] = useState<TourState | "">("");
  /* The overlay registers how to measure what it covers; the scene asks through the bridge. */
  const insetRef = useRef<() => number>(() => 0);
  const rightInsetRef = useRef<() => number>(() => 0);
  const framingRef = useRef<() => string>(() => "");
  /* Scrolling moves between the views (the default); free roam walks instead. */
  const [free, setFree] = useState(false);
  const freeRef = useRef(false);
  const readyStateRef = useRef(false);
  const scrollRef = useRef<ScrollInput | null>(null);
  /* `stop` in the URL: a held shot with no page controls. */
  const [bare, setBare] = useState(false);

  /* One of the house songs per visit; the mp3 itself loads on the first unmute. */
  useEffect(() => {
    const asked = SONGS.find((x) => x.id === new URLSearchParams(window.location.search).get("song"));
    if (asked) pickSong(asked);
    getSongClock().setSong(chooseSong());
  }, []);

  /* Start the scene as the page opens. */
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (!hasWebGL2()) {
      setFailDetail("no WebGL2");
      setStatus("failed");
      return;
    }
    let cancelled = false;
    let handle: LiteHandle | null = null;
    const params = new URLSearchParams(window.location.search);
    const num = (key: string): number | undefined => {
      const v = params.get(key);
      return v !== null && v !== "" && Number.isFinite(Number(v)) ? Number(v) : undefined;
    };
    const shot = num("stop");
    setBare(shot !== undefined);
    const clock = getSongClock();
    clock.prefetch();
    const bridge = installMuseumBridge({
      onFocus: setFocusId,
      onBuildProgress: (f) => setProgress((p) => Math.max(p, Math.min(1, Math.max(0, f)))),
      onReady: () => {
        /* Only on the first reveal of the visit; a remount keeps the song where it is. */
        if (!readyRef.current && !clock.getState().audible) clock.seek(dropLeadIn(getSong(), DROP_LEAD_SECONDS));
        readyRef.current = true;
        setProgress(1);
        setStatus((s) => (s === "loading" ? "ready" : s));
        /* Keys reach the canvas only while it has focus, so arrows still scroll the page otherwise. */
        canvas.focus({ preventScroll: true });
      },
      onIntroDone: () => {},
      onTour: (state) => setTour(state as TourState),
      onWalk: () => {},
      pointerLocked: () => document.pointerLockElement === canvas,
      scrollDelta: () => scrollRef.current?.take() ?? 0,
      scrollHeld: () => scrollRef.current?.held() ?? false,
      bottomInset: () => insetRef.current(),
      rightInset: () => rightInsetRef.current(),
      framing: () => framingRef.current(),
    });
    bridgeRef.current = bridge;
    const tier = params.get("tier");
    const mobile = tier === "mobile" || (tier !== "desktop" && window.matchMedia("(pointer: coarse)").matches);
    import("./scene")
      .then(({ createMuseumLite }) => {
        if (cancelled) return;
        handle = createMuseumLite({
          canvas,
          song: getSong,
          time: clock.time,
          bridge: window.museumBridge ?? null,
          mobile,
          fixedTime: num("t"),
          shot,
          maxPixelRatio: num("dpr") ?? 2,
          waitForGpu: params.has("gpu"),
        });
        window.museumLite = handle.stats;
      })
      .catch((err) => {
        console.warn("[museum-lite]", err);
        setFailDetail(err instanceof Error ? `${err.name}: ${err.message}` : String(err));
        setStatus("failed");
      });
    return () => {
      cancelled = true;
      if (document.pointerLockElement) document.exitPointerLock();
      handle?.dispose();
      bridge.dispose();
      bridgeRef.current = null;
      delete window.museumLite;
    };
  }, []);

  /* The wheel and swipes on the canvas scroll through the museum while it is ready and not in free roam. */
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const input = attachScrollInput(canvas, () => readyStateRef.current && !freeRef.current);
    scrollRef.current = input;
    return () => {
      input.dispose();
      scrollRef.current = null;
    };
  }, []);

  /* Pointer lock (desktop mouse aim in free roam, started by a click on the canvas): the page shows a prompt for it. */
  const [locked, setLocked] = useState(false);
  useEffect(() => {
    const onChange = () => setLocked(document.pointerLockElement === canvasRef.current);
    document.addEventListener("pointerlockchange", onChange);
    return () => document.removeEventListener("pointerlockchange", onChange);
  }, []);
  const [desktop, setDesktop] = useState(false);
  useEffect(() => {
    setDesktop(!window.matchMedia("(pointer: coarse)").matches);
  }, []);
  /* "Click to aim" shows for a few seconds each time the scene is ready and the pointer is free. */
  const [hint, setHint] = useState<"in" | "out" | null>(null);

  /* Tell the scene when the page is off screen so it can drop to a trickle of frames. */
  useEffect(() => {
    const el = sectionRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([e]) => {
        bridgeRef.current?.setVisible(e.isIntersecting);
        if (!e.isIntersecting && document.activeElement === canvasRef.current) canvasRef.current?.blur();
      },
      { threshold: 0.05 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  /* Phones: keep a horizontal swipe from becoming browser back/forward, stop iOS's pinch and
     double-tap zoom on the canvas, and notice the GPU context being taken away. */
  useEffect(() => {
    const canvas = canvasRef.current;
    const el = sectionRef.current;
    if (!canvas || !el) return;
    const root = document.documentElement;
    const prev = [root.style.overscrollBehaviorX, document.body.style.overscrollBehaviorX];
    root.style.overscrollBehaviorX = "none";
    document.body.style.overscrollBehaviorX = "none";
    const stop = (e: Event) => e.preventDefault();
    el.addEventListener("gesturestart", stop);
    el.addEventListener("gesturechange", stop);
    el.addEventListener("dblclick", stop);
    const onLost = (e: Event) => {
      e.preventDefault();
      setStatus("lost");
    };
    canvas.addEventListener("webglcontextlost", onLost);
    return () => {
      root.style.overscrollBehaviorX = prev[0];
      document.body.style.overscrollBehaviorX = prev[1];
      el.removeEventListener("gesturestart", stop);
      el.removeEventListener("gesturechange", stop);
      el.removeEventListener("dblclick", stop);
      canvas.removeEventListener("webglcontextlost", onLost);
    };
  }, []);

  const send = useCallback((cmd: MuseumCommand) => {
    bridgeRef.current?.send(cmd);
    /* Hide Browse projects at once; the scene's onTour confirms (or corrects) the state. */
    if (cmd === "browse") setTour("touring");
  }, []);
  const ready = status === "ready";
  useEffect(() => {
    readyStateRef.current = ready;
  }, [ready]);
  const toggleFree = useCallback(() => {
    const on = !freeRef.current;
    freeRef.current = on;
    setFree(on);
    bridgeRef.current?.send(on ? "mode:free" : "mode:scroll");
    if (!on && document.pointerLockElement) document.exitPointerLock();
    /* Keys go to the scene straight away (WASD in free roam, arrows either way). */
    canvasRef.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    if (!ready || !desktop || !free || locked) {
      setHint(null);
      return;
    }
    setHint("in");
    const fade = window.setTimeout(() => setHint("out"), 4000);
    const gone = window.setTimeout(() => setHint(null), 4800);
    return () => {
      window.clearTimeout(fade);
      window.clearTimeout(gone);
    };
  }, [ready, desktop, free, locked]);
  const aim: AimPrompt = !ready || !desktop || !free ? null : locked ? "locked" : hint === "in" ? "hint" : hint === "out" ? "hint-out" : null;

  return (
    <section ref={sectionRef} id="museum" aria-label="Museum after hours" className="relative h-svh w-full overflow-hidden overscroll-x-none bg-[#06070a]">
      <canvas
        id="museum-canvas"
        ref={canvasRef}
        tabIndex={0}
        aria-label="3D museum of Ben Adams's projects. Scroll, swipe or use the arrow keys to move between the exhibits, or turn on free roam to walk around."
        className={`absolute inset-0 block h-full w-full outline-none transition-opacity duration-700 ${ready ? "opacity-100" : "opacity-0"}`}
        style={{ touchAction: ready ? "none" : "pan-y", WebkitTouchCallout: "none", WebkitTapHighlightColor: "transparent", userSelect: "none" }}
      />

      {!bare && <MuteButton prompt={status !== "failed" && status !== "lost"} aim={aim} />}

      {ready && !bare && (
        <MuseumOverlay focusId={focusId} tour={tour} free={free} onToggleFree={toggleFree} touch={!desktop} send={send} insetRef={insetRef} rightInsetRef={rightInsetRef} framingRef={framingRef} />
      )}
      <Poster status={status} detail={failDetail} progress={progress} phase="build" onReload={() => window.location.reload()} />
    </section>
  );
}
