import { LinearFilter, VideoTexture } from "three";
import { MUSEUM_VIDEOS } from "../museum/constants";
import type { BayBuild } from "./hall";

/**
 * A few exhibits show a short loop of the project in their lead frame instead of the still, as in
 * museum/scripts/exhibit_video.gd. Only the exhibit in focus plays, through one <video> element, and
 * the art shader crossfades from the still to the video once frames are coming, and back when focus
 * moves on. Reduced motion: no videos. A page hidden or scrolled away pauses it.
 *
 * The Godot build needs Theora files from the CDN, which browsers no longer play. Here the browser
 * decodes, so the loops are the homepage's own mp4s, cropped in the shader to fill the frame.
 */

/** Exhibit id to its loop on this site (the sources scripts/museum-videos.mjs transcodes: keep the two in step). */
const CLIPS: Record<string, string> = {
  mfrs: "/mfrs/loop.mp4",
  oathkeep: "/oathkeep/unlit-hall.mp4",
  prognosticator: "/prognosticator/stadium/loop.mp4",
  warehouse: "/prognosticator/warehouse/loop.mp4",
};
/** Seconds for the crossfade either way. */
const FADE = 0.45;

export class ExhibitVideo {
  private urls: string[];
  private el: HTMLVideoElement | null = null;
  private tex: VideoTexture | null = null;
  /** The bay the player is on, or -1. */
  private bay = -1;
  private mix = 0;
  private paused = false;

  constructor(
    private bays: BayBuild[],
    ids: string[],
    reduced: boolean,
  ) {
    this.urls = ids.map((id) => (!reduced && MUSEUM_VIDEOS.includes(id) ? (CLIPS[id] ?? "") : ""));
    if (!this.urls.some(Boolean)) return;
    const el = document.createElement("video");
    el.muted = true;
    el.loop = true;
    el.playsInline = true;
    el.preload = "auto";
    this.el = el;
    this.tex = new VideoTexture(el);
    this.tex.minFilter = LinearFilter;
    this.tex.generateMipmaps = false;
  }

  /** `want`: the exhibit in focus, or -1. `active`: false while the page is hidden or scrolled away. */
  update(want: number, dt: number, active: boolean): void {
    const el = this.el;
    if (!el || !this.tex) return;
    if (this.bay >= 0 && this.paused !== !active) {
      this.paused = !active;
      if (this.paused) el.pause();
      else void el.play().catch(() => {});
    }
    const lead = this.bay >= 0 ? this.bays[this.bay].pictures[0] : undefined;
    /* fade in only once real frames are coming */
    const goal = lead && this.bay === want && !el.paused && el.currentTime > 0.1 && el.videoWidth > 0 ? 1 : 0;
    const step = dt / FADE;
    this.mix = this.mix < goal ? Math.min(goal, this.mix + step) : Math.max(goal, this.mix - step);
    if (lead) {
      if (goal === 1 && lead.videoUv.value.z === 0) {
        /* crop the video to fill the frame */
        const k = el.videoWidth / el.videoHeight / lead.aspect;
        lead.videoUv.value.set(k > 1 ? 1 / k : 1, k > 1 ? 1 : k, 1, 0);
      }
      lead.video.value = this.tex;
      lead.videoMix.value = this.mix * this.mix * (3 - 2 * this.mix);
    }
    /* faded out (or never in): move the player to the exhibit in focus, if it has a video */
    if (this.mix <= 0 && this.bay !== want) {
      if (lead) {
        el.pause();
        lead.video.value = null;
        lead.videoMix.value = 0;
      }
      this.bay = -1;
      const url = want >= 0 ? this.urls[want] : "";
      if (url && this.bays[want].pictures.length) {
        el.src = url;
        this.paused = !active;
        if (active) void el.play().catch(() => {});
        this.bay = want;
      }
    }
  }

  dispose(): void {
    if (this.el) {
      this.el.pause();
      this.el.removeAttribute("src");
      this.el.load();
    }
    this.tex?.dispose();
  }
}
