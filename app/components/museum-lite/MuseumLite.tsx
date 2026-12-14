"use client";

import { ChevronDown, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { GamePoster } from "../museum/GamePoster";
import { installMuseumBridge, type BridgeHandle, type MuseumCommand, type TourState } from "../museum/museumBridge";
import { MuseumOverlay } from "../museum/MuseumOverlay";
import { MuteButton, type AimPrompt } from "../museum/MuteButton";
import { Poster, type PosterStatus } from "../museum/Poster";
import { attachScrollInput, type ScrollInput } from "../museum/scrollInput";
import { getSongClock } from "../museum/songClock";
import { chooseSong, dropLeadIn, getSong, pickSong, SONGS } from "../museum/songs";
import type { SizedExhibit } from "./exhibits";
import type { LiteHandle, LiteStats } from "./scene";

declare global {
  interface Window {
    /** The scene's measurements, for the Playwright timing scripts. */
    museumLite?: LiteStats;
  }
}

/* The scene opens on the build: the first drop lands this many seconds after it appears. */
const DROP_LEAD_SECONDS = 8.5;
/* Embedded: how long the hero has the page to itself after it loads, ms. */
const HERO_MS = 3000;
/* Embedded, running by itself: seconds at the stage before the tour sets off, at the entrance
   before it goes back, and at an exhibit a visitor left paused before the tour picks up again. */
const SELF_HOLD: Partial<Record<TourState, [number, MuseumCommand]>> = { stage: [24, "browse"], end: [6, "goto:stage"], paused: [10, "tour:play"] };

function hasWebGL2(): boolean {
  try {
    return !!document.createElement("canvas").getContext("webgl2");
  } catch {
    return false;
  }
}

/**
 * The museum, drawn with three.js (scene.ts): /museum full screen, and the homepage's section under
 * its hero. The page's side (overlay, details panel, menu, music: ../museum) talks to the scene
 * through window.museumBridge, the surface the Godot build it replaced answered. There is no engine
 * to download, so the scene starts as the page opens and the poster is up only while the shaders
 * compile.
 *
 * `embedded` is the homepage's section. There the scene runs by itself, silent and with no
 * controls: it takes no input, so the page scrolls past it, and it draws only while on screen. It
 * starts once the hero has had its moment or the visitor first moves the page. "Experience my
 * portfolio" turns the same running scene into the one you walk through, in place: the section
 * takes the screen, the page stops scrolling under it, and the controls appear. The close button
 * hands the page back.
 *
 * Query parameters, for measuring: `song` picks the song by id, `t` holds it at that many seconds, `stop` holds that tour
 * position with no page controls, `dpr` caps the pixel ratio, `tier=mobile|desktop` forces the
 * quality tier, `gpu` waits for the GPU every frame (so the frame times in `window.museumLite`
 * include it). `scene=off` builds no scene: the page's controls come up with nothing behind them,
 * and the e2e tests play the scene's part through the bridge.
 */
export function MuseumLite({ exhibits, embedded = false }: { exhibits: SizedExhibit[]; embedded?: boolean }) {
  /* Embedded: false while the scene runs by itself, true once the visitor has stepped in. */
  const [entered, setEntered] = useState(false);
  const enteredRef = useRef(false);
  const active = !embedded || entered;
  const startRef = useRef<() => void>(() => {});
  const visibleRef = useRef(!embedded);
  const soughtRef = useRef(false);
  const [failDetail, setFailDetail] = useState("");
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const bridgeRef = useRef<BridgeHandle | null>(null);
  const [status, setStatus] = useState<PosterStatus>("loading");
  const [progress, setProgress] = useState(0);
  const readyRef = useRef(false);
  /* The scene opens on the build before a drop, the first time it is both ready and on screen. */
  const seekOnce = useCallback(() => {
    if (soughtRef.current || !readyRef.current || !visibleRef.current) return;
    soughtRef.current = true;
    const clock = getSongClock();
    if (!clock.getState().audible) clock.seek(dropLeadIn(getSong(), DROP_LEAD_SECONDS));
  }, []);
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

  /* Start the scene: as the page opens, or embedded, when the hero is done with the page. */
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;
    let started = false;
    let disposeScene = () => {};
    const start = () => {
      if (started || cancelled) return;
      started = true;
      disposeScene = boot(canvas, () => cancelled);
    };
    startRef.current = start;
    if (!embedded) {
      start();
      return () => {
        cancelled = true;
        disposeScene();
      };
    }
    /* The scene is an extra, never part of the first paint, and building it would stutter the
       hero's title while that is still animating. So it starts when the visitor first moves the
       page, or a few seconds after the page has loaded, whichever is first; and not by itself at
       all for a visitor who asked for less motion or less data. */
    const quiet =
      window.matchMedia("(prefers-reduced-motion: reduce)").matches || Boolean((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData);
    const INTENT = ["scroll", "wheel", "touchstart", "keydown"] as const;
    let timer = 0;
    const go = () => {
      window.clearTimeout(timer);
      for (const type of INTENT) window.removeEventListener(type, go);
      start();
    };
    const armed = () => {
      timer = window.setTimeout(go, HERO_MS);
    };
    if (!quiet) {
      for (const type of INTENT) window.addEventListener(type, go, { passive: true, once: true });
      if (document.readyState === "complete") armed();
      else window.addEventListener("load", armed, { once: true });
    }
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      window.removeEventListener("load", armed);
      for (const type of INTENT) window.removeEventListener(type, go);
      disposeScene();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per mount: `boot` reads only refs and setters
  }, []);

  /** Builds the scene on the canvas; returns how to take it down. */
  const boot = (canvas: HTMLCanvasElement, isCancelled: () => boolean): (() => void) => {
    const params = new URLSearchParams(window.location.search);
    const off = params.get("scene") === "off";
    if (!off && !hasWebGL2()) {
      setFailDetail("no WebGL2");
      setStatus("failed");
      return () => {};
    }
    const cancelled = isCancelled;
    const num = (key: string): number | undefined => {
      const v = params.get(key);
      return v !== null && v !== "" && Number.isFinite(Number(v)) ? Number(v) : undefined;
    };
    const shot = num("stop");
    setBare(shot !== undefined);
    const clock = getSongClock();
    /* the song's bytes are for a visitor who is in the museum, not one scrolling past it */
    if (!embedded) clock.prefetch();
    const bridge = installMuseumBridge({
      onFocus: setFocusId,
      onBuildProgress: (f) => setProgress((p) => Math.max(p, Math.min(1, Math.max(0, f)))),
      onReady: () => {
        readyRef.current = true;
        seekOnce();
        setProgress(1);
        setStatus((s) => (s === "loading" ? "ready" : s));
        /* Keys reach the canvas only while it has focus, so arrows still scroll the page otherwise. */
        if (!embedded || enteredRef.current) canvas.focus({ preventScroll: true });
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
    bridge.setVisible(visibleRef.current);
    let handle: LiteHandle | null = null;
    const tier = params.get("tier");
    const mobile = tier === "mobile" || (tier !== "desktop" && window.matchMedia("(pointer: coarse)").matches);
    if (off) {
      window.museumBridge?.onReady();
      return () => {
        bridge.dispose();
        bridgeRef.current = null;
      };
    }
    import("./scene")
      .then(({ createMuseumLite }) => {
        if (cancelled()) return;
        handle = createMuseumLite({
          canvas,
          exhibits,
          song: getSong,
          time: clock.time,
          bridge: window.museumBridge ?? null,
          mobile,
          fixedTime: num("t"),
          shot,
          maxPixelRatio: num("dpr") ?? 2,
          waitForGpu: params.has("gpu"),
          sleepHidden: embedded,
        });
        window.museumLite = handle.stats;
      })
      .catch((err) => {
        console.warn("[museum]", err);
        setFailDetail(err instanceof Error ? `${err.name}: ${err.message}` : String(err));
        setStatus("failed");
      });
    return () => {
      if (document.pointerLockElement) document.exitPointerLock();
      handle?.dispose();
      bridge.dispose();
      bridgeRef.current = null;
      delete window.museumLite;
    };
  };

  /* The wheel and swipes on the canvas scroll through the museum while it is ready and not in free roam. */
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const input = attachScrollInput(canvas, () => readyStateRef.current && !freeRef.current && (!embedded || enteredRef.current));
    scrollRef.current = input;
    return () => {
      input.dispose();
      scrollRef.current = null;
    };
  }, [embedded]);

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
        visibleRef.current = e.isIntersecting;
        seekOnce();
        bridgeRef.current?.setVisible(e.isIntersecting);
        if (!e.isIntersecting && document.activeElement === canvasRef.current) canvasRef.current?.blur();
      },
      { threshold: 0.05 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [seekOnce]);

  /* Notice the GPU context being taken away. */
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onLost = (e: Event) => {
      e.preventDefault();
      setStatus("lost");
    };
    canvas.addEventListener("webglcontextlost", onLost);
    return () => canvas.removeEventListener("webglcontextlost", onLost);
  }, []);

  /* Phones, while the visitor is in the museum: keep a horizontal swipe from becoming browser
     back/forward, and stop iOS's pinch and double-tap zoom on the canvas. */
  useEffect(() => {
    const el = sectionRef.current;
    if (!el || !active) return;
    const root = document.documentElement;
    const prev = [root.style.overscrollBehaviorX, document.body.style.overscrollBehaviorX];
    root.style.overscrollBehaviorX = "none";
    document.body.style.overscrollBehaviorX = "none";
    const stop = (e: Event) => e.preventDefault();
    el.addEventListener("gesturestart", stop);
    el.addEventListener("gesturechange", stop);
    el.addEventListener("dblclick", stop);
    return () => {
      root.style.overscrollBehaviorX = prev[0];
      document.body.style.overscrollBehaviorX = prev[1];
      el.removeEventListener("gesturestart", stop);
      el.removeEventListener("gesturechange", stop);
      el.removeEventListener("dblclick", stop);
    };
  }, [active]);

  /* Embedded: the visitor steps into the museum, and back out of it. */
  const enter = useCallback(() => {
    enteredRef.current = true;
    setEntered(true);
    startRef.current();
  }, []);
  const leave = useCallback(() => {
    enteredRef.current = false;
    setEntered(false);
    if (document.pointerLockElement) document.exitPointerLock();
    if (freeRef.current) {
      freeRef.current = false;
      setFree(false);
      bridgeRef.current?.send("mode:scroll");
    }
    const clock = getSongClock();
    if (clock.getState().audible || clock.getState().loading) void clock.setAudible(false);
    canvasRef.current?.blur();
  }, []);
  /* While they are in, the section is the screen: the page is held still under it. */
  useEffect(() => {
    if (!embedded || !entered) return;
    const root = document.documentElement;
    const prev = root.style.overflow;
    sectionRef.current?.scrollIntoView({ block: "start", behavior: "instant" });
    root.style.overflow = "hidden";
    getSongClock().prefetch();
    canvasRef.current?.focus({ preventScroll: true });
    return () => {
      root.style.overflow = prev;
    };
  }, [embedded, entered]);

  /* Embedded and nobody in: the museum shows itself round. It holds the stage for the drop, takes
     the tour, and goes back to start again; only time on screen counts. */
  const tourRef = useRef<TourState | "">("");
  useEffect(() => {
    tourRef.current = tour;
  }, [tour]);
  useEffect(() => {
    if (!embedded || entered || status !== "ready") return;
    let state: TourState | "" = "";
    let held = 0;
    const id = window.setInterval(() => {
      if (!visibleRef.current || document.visibilityState !== "visible") return;
      if (tourRef.current !== state) {
        state = tourRef.current;
        held = 0;
      }
      const next = state ? SELF_HOLD[state] : undefined;
      if (next && ++held > next[0]) {
        held = 0;
        bridgeRef.current?.send(next[1]);
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [embedded, entered, status]);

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
    <section ref={sectionRef} id="museum" aria-label="Museum after hours" className="relative z-10 h-svh w-full overflow-hidden overscroll-x-none bg-[#06070a]">
      {/* embedded: the poster is what the section is until the scene is up, and what it stays where the scene cannot run */}
      {embedded && <GamePoster />}
      <canvas
        id="museum-canvas"
        ref={canvasRef}
        tabIndex={active ? 0 : -1}
        aria-hidden={active ? undefined : true}
        aria-label="3D museum of Ben Adams's projects. Scroll, swipe or use the arrow keys to move between the exhibits, or turn on free roam to walk around."
        className={`absolute inset-0 block h-full w-full outline-none transition-opacity duration-700 ${ready ? "opacity-100" : "opacity-0"} ${active ? "" : "pointer-events-none"}`}
        style={{ touchAction: ready && active ? "none" : "pan-y", WebkitTouchCallout: "none", WebkitTapHighlightColor: "transparent", userSelect: "none" }}
      />

      {active && !bare && <MuteButton prompt={status !== "failed" && status !== "lost"} aim={aim} />}

      {ready && active && !bare && (
        <MuseumOverlay focusId={focusId} tour={tour} free={free} onToggleFree={toggleFree} touch={!desktop} send={send} exhibits={exhibits} insetRef={insetRef} rightInsetRef={rightInsetRef} framingRef={framingRef} />
      )}
      {active && <Poster status={status} detail={failDetail} progress={progress} phase="build" onReload={() => window.location.reload()} />}

      {embedded && !entered && (
        <>
          <div
            className="pointer-events-none absolute inset-x-0 bottom-0 h-1/3"
            style={{ background: "linear-gradient(to top, rgba(6,7,10,0.85) 0%, rgba(6,7,10,0) 100%)" }}
            aria-hidden="true"
          />
          <div
            className="absolute inset-x-0 bottom-0 flex flex-col items-center px-6 text-center"
            style={{ paddingBottom: "max(1.25rem, calc(env(safe-area-inset-bottom) + 0.75rem))" }}
          >
            <button
              type="button"
              onClick={enter}
              className="inline-flex h-14 min-w-64 items-center justify-center bg-white px-6 text-sm font-bold uppercase tracking-widest text-black transition-colors hover:bg-[#ff2a2a] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white sm:px-8 sm:text-base"
            >
              Experience my portfolio
            </button>
            <a
              href="#projects"
              className="mt-2 inline-flex min-h-11 items-center gap-1.5 px-3 text-xs text-gray-300 underline-offset-4 transition-colors hover:text-white hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
            >
              Prefer the boring version? Keep scrolling
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          </div>
        </>
      )}
      {/* under the mute button: the details panel has the top right corner */}
      {embedded && entered && (
        <button
          type="button"
          onClick={leave}
          aria-label="Close the museum"
          title="Close the museum"
          className="absolute left-[max(1rem,env(safe-area-inset-left))] top-[calc(max(1rem,env(safe-area-inset-top))+3.75rem)] z-30 inline-flex h-11 w-11 items-center justify-center border border-white/25 bg-black/60 text-white transition-colors hover:border-white hover:bg-white hover:text-black focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      )}
    </section>
  );
}
