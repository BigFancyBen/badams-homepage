"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ArrowLeft, ChevronDown, ChevronUp, Volume2, VolumeX } from "lucide-react";
import { getSongClock } from "../museum/songClock";
import { dropLeadIn, SONGS } from "../museum/songs";
import type { LiteHandle, LiteStats } from "./scene";

declare global {
  interface Window {
    /** The spike's measurements, for the Playwright timing script. */
    museumLite?: LiteStats;
  }
}

const BUTTON =
  "flex h-11 w-11 items-center justify-center border border-white/15 bg-black/50 text-white/80 backdrop-blur-sm hover:bg-black/70 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-500";

/**
 * A slice of the museum hall drawn with three.js instead of the Godot export: a feasibility spike
 * (see scene.ts). Query parameters, for measuring: `t` holds the song at that many seconds, `stop`
 * starts at that stop, `dpr` caps the pixel ratio, `tier=mobile|desktop` forces the quality tier, `gpu` waits for the GPU every frame
 * (so the frame times in `window.museumLite` include it).
 */
export function MuseumLite() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const handleRef = useRef<LiteHandle | null>(null);
  const [failed, setFailed] = useState(false);
  const clock = getSongClock();
  const sound = useSyncExternalStore(clock.subscribe, clock.getState, clock.getState);
  const on = sound.audible || sound.loading;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;
    const params = new URLSearchParams(window.location.search);
    const num = (key: string): number | undefined => {
      const v = params.get(key);
      return v !== null && v !== "" && Number.isFinite(Number(v)) ? Number(v) : undefined;
    };
    const song = SONGS.find((s) => s.id === clock.getState().songId) ?? SONGS[0];
    /* Open a little before the first drop, so the build and the drop are the first thing seen. */
    if (!clock.getState().audible) clock.seek(dropLeadIn(song, 9));
    const tier = params.get("tier");
    const mobile = tier === "mobile" || (tier !== "desktop" && window.matchMedia("(pointer: coarse)").matches);
    import("./scene")
      .then(({ createMuseumLite }) => {
        if (cancelled) return;
        const handle = createMuseumLite({
          canvas,
          song,
          time: clock.time,
          mobile,
          reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
          fixedTime: num("t"),
          startStop: num("stop"),
          maxPixelRatio: num("dpr") ?? 2,
          waitForGpu: params.has("gpu"),
        });
        handleRef.current = handle;
        window.museumLite = handle.stats;
      })
      .catch(() => setFailed(true));
    return () => {
      cancelled = true;
      handleRef.current?.dispose();
      handleRef.current = null;
      delete window.museumLite;
    };
  }, [clock]);

  return (
    <div className="fixed inset-0 overflow-hidden bg-[#06070a]">
      <canvas ref={canvasRef} className="block h-full w-full touch-none" aria-label="The museum hall" />
      {failed && (
        <p role="alert" className="absolute inset-x-6 top-1/2 -translate-y-1/2 text-center text-sm text-white/80">
          The hall could not start: this browser did not provide WebGL 2. Try another browser, or turn on hardware
          acceleration.
        </p>
      )}
      <div className="absolute left-3 top-3 pt-[env(safe-area-inset-top)]">
        <Link href="/" aria-label="Back to the homepage" className={BUTTON}>
          <ArrowLeft size={20} aria-hidden />
        </Link>
      </div>
      <div className="absolute bottom-3 right-3 flex flex-col gap-2 pb-[env(safe-area-inset-bottom)]">
        <button type="button" aria-label={on ? "Mute the music" : "Play the music"} aria-pressed={on} className={BUTTON} onClick={() => void clock.toggle()}>
          {on ? <Volume2 size={20} aria-hidden /> : <VolumeX size={20} aria-hidden />}
        </button>
        <button type="button" aria-label="Previous stop" className={BUTTON} onClick={() => handleRef.current?.step(-1)}>
          <ChevronUp size={20} aria-hidden />
        </button>
        <button type="button" aria-label="Next stop" className={BUTTON} onClick={() => handleRef.current?.step(1)}>
          <ChevronDown size={20} aria-hidden />
        </button>
      </div>
    </div>
  );
}
