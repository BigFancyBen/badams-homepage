import type { Song } from "../museum/songs";

/**
 * What the lights read each frame: the song position and everything derived from it and the cue
 * sheet. A port of museum/scripts/clock.gd's `_refresh`, so the two agree on what a "drop" or a
 * "build" is. The song time itself comes from the page's SongClock (app/components/museum/songClock.ts).
 */
export interface Beat {
  /** Song seconds, [0, loopSeconds). */
  t: number;
  /** Seconds since the last frame. */
  dt: number;
  beat: number;
  bar: number;
  /** Bars since the current drop began (equal to `bar` outside a drop). */
  dbar: number;
  /** Section energy, 0 to 1. */
  e: number;
  sec: string;
  /** 0 to 1 over the last four bars of a break that runs into a drop. */
  build: number;
  /** Kick pulse: 1 on the beat, decaying. */
  kp: number;
  /** Downbeat pulse: 1 on the bar, decaying. */
  down: number;
  /** 0.15 for the blackout on the last beat before a drop, otherwise 1. */
  black: number;
  isDrop: boolean;
}

const BUILD_BARS = 4;

export const fposmod = (a: number, b: number): number => ((a % b) + b) % b;
export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export function smoothstep(a: number, b: number, x: number): number {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

export function makeBeat(): Beat {
  return { t: 0, dt: 0, beat: 0, bar: 0, dbar: 0, e: 0.3, sec: "intro", build: 0, kp: 0, down: 0, black: 1, isDrop: false };
}

export function refreshBeat(out: Beat, song: Song, t: number, dt: number): void {
  const secs = song.sections;
  out.t = t;
  out.dt = dt;
  out.beat = (t * song.bpm) / 60;
  out.bar = out.beat / 4;
  const bw = fposmod(out.bar, song.bars);
  let idx = secs.findIndex((s) => bw >= s.from && bw < s.to);
  if (idx < 0) idx = 0;
  const sec = secs[idx];
  const next = secs[(idx + 1) % secs.length];
  out.sec = sec.name;
  out.e = sec.energy;
  out.isDrop = sec.name === "drop";
  out.dbar = out.bar;
  if (out.isDrop) {
    /* A drop may be cut into several cue sections: the phrases count from where the run began. */
    let first = idx;
    while (first > 0 && secs[first - 1].name === "drop") first--;
    out.dbar = out.bar - secs[first].from;
  }
  out.build = 0;
  out.black = 1;
  if (sec.name === "break") {
    let last = idx;
    while (last + 1 < secs.length && secs[last + 1].name === "break") last++;
    const to = secs[last].to;
    if (secs[(last + 1) % secs.length].name === "drop") {
      out.build = clamp((bw - (to - BUILD_BARS)) / BUILD_BARS, 0, 1);
      out.e = 0.25 + 0.4 * Math.pow(out.build, 1.5);
      if (bw > to - 0.25) out.black = 0.15;
    }
  } else if (next.name !== "drop") {
    out.e = lerp(out.e, next.energy, smoothstep(sec.to - 0.5, sec.to, bw));
  }
  out.kp = sec.kick ? Math.exp(-fposmod(out.beat, 1) * 4.5) : 0;
  out.down = sec.kick ? Math.exp(-fposmod(out.bar, 1) * 4) : 0;
}
