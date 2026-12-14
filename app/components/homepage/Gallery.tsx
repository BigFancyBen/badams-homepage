"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useReducedMotion } from "../../hooks/useReducedMotion";

export interface Shot {
  src: string;
  label: string;
  caption?: string;
  alt: string;
  /** A muted loop to play over the still. */
  video?: string;
}

interface GalleryProps {
  shots: Shot[];
  /** Names the row of chips for assistive tech, e.g. "Oathkeep screenshots". */
  label: string;
  /** CSS aspect-ratio of the frame. */
  aspect?: string;
  /** `cover` crops the still to the frame; `contain` shows all of it on `background`. */
  fit?: "cover" | "contain";
  background?: string;
  /** For the first picture on the page: fetched at once, ahead of everything else. */
  eager?: boolean;
}

const noSubscription = () => () => {};

/** True where the browser has been asked to save data; loops then wait for a press of play. */
function useSaveData(): boolean {
  return useSyncExternalStore(
    noSubscription,
    () => (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true,
    () => false,
  );
}

function useInView<T extends Element>(rootMargin: string) {
  const ref = useRef<T>(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { rootMargin });
    observer.observe(el);
    return () => observer.disconnect();
  }, [rootMargin]);
  return [ref, inView] as const;
}

const ARROW =
  "absolute top-1/2 -translate-y-1/2 flex h-11 w-9 items-center justify-center bg-black/55 text-white/80 transition-colors hover:bg-black/80 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-white";

/**
 * One frame and a row of chips that choose what is in it. Nothing moves until the visitor asks:
 * the only motion is a loop playing in its own shot, and only while the frame is on screen.
 *
 * Only the first still is in the page to begin with. The rest are fetched the first time a chip
 * or arrow is touched, and stay mounted so going back to one is instant.
 */
export function Gallery({ shots, label, aspect = "16 / 9", fit = "cover", background = "#000", eager = false }: GalleryProps) {
  const [index, setIndex] = useState(0);
  const [preview, setPreview] = useState<number | null>(null);
  const [armed, setArmed] = useState(false);
  const [userPlaying, setUserPlaying] = useState<boolean | null>(null);
  /* The loop that has frames to show. Until then its still shows through. */
  const [ready, setReady] = useState<string | null>(null);
  const reducedMotion = useReducedMotion();
  const saveData = useSaveData();
  const [frameRef, inView] = useInView<HTMLDivElement>("200px 0px");
  const touchStart = useRef<{ x: number; y: number } | null>(null);

  const active = preview ?? index;
  const shot = shots[active];
  const many = shots.length > 1;
  const playing = userPlaying ?? (!reducedMotion && !saveData);
  const objectFit = fit === "cover" ? "object-cover" : "object-contain";

  const select = (next: number) => {
    setArmed(true);
    setPreview(null);
    setIndex((next + shots.length) % shots.length);
  };

  return (
    <div className="flex w-full flex-col gap-3">
      <div
        ref={frameRef}
        className="relative w-full overflow-hidden border border-white/10"
        style={{ aspectRatio: aspect, background }}
        onTouchStart={(e) => {
          touchStart.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        }}
        onTouchEnd={(e) => {
          const start = touchStart.current;
          touchStart.current = null;
          if (!start || !many) return;
          const dx = e.changedTouches[0].clientX - start.x;
          const dy = e.changedTouches[0].clientY - start.y;
          if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5) select(index + (dx < 0 ? 1 : -1));
        }}
      >
        {shots.map((s, i) =>
          i === 0 || armed ? (
            // eslint-disable-next-line @next/next/no-img-element -- committed at display size; the optimizer has nothing to add
            <img
              key={s.src}
              src={s.src}
              alt={i === active ? s.alt : ""}
              aria-hidden={i === active ? undefined : true}
              className={`absolute inset-0 h-full w-full transition-opacity duration-200 ${objectFit} ${i === active ? "opacity-100" : "opacity-0"}`}
              loading={i === 0 && !eager ? "lazy" : "eager"}
              fetchPriority={i === 0 && eager ? "high" : undefined}
              decoding="async"
              draggable={false}
            />
          ) : null,
        )}

        {shot.video && playing && inView && (
          <video
            key={shot.video}
            ref={(video) => {
              if (!video) return;
              video.muted = true;
              video.play().catch(() => {});
            }}
            src={shot.video}
            onPlaying={() => setReady(shot.video ?? null)}
            className={`absolute inset-0 h-full w-full object-cover ${ready === shot.video ? "opacity-100" : "opacity-0"}`}
            aria-hidden="true"
            autoPlay
            muted
            loop
            playsInline
            preload="none"
          />
        )}

        {many && (
          <>
            <button type="button" className={`${ARROW} left-0`} aria-label="Previous" onClick={() => select(index - 1)}>
              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M15 5l-7 7 7 7" />
              </svg>
            </button>
            <button type="button" className={`${ARROW} right-0`} aria-label="Next" onClick={() => select(index + 1)}>
              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M9 5l7 7-7 7" />
              </svg>
            </button>
          </>
        )}

        {shot.video && (
          <button
            type="button"
            className="absolute bottom-0 right-0 flex h-11 w-11 items-center justify-center bg-black/55 text-white/80 transition-colors hover:bg-black/80 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
            aria-label={playing ? "Pause video" : "Play video"}
            onClick={() => setUserPlaying(!playing)}
          >
            <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              {playing ? <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" /> : <path d="M8 5l11 7-11 7z" />}
            </svg>
          </button>
        )}
      </div>

      {many && (
        <div role="group" aria-label={label} className="flex flex-wrap gap-1.5" onPointerLeave={() => setPreview(null)}>
          {shots.map((s, i) => (
            <button
              key={s.src}
              type="button"
              aria-pressed={i === index}
              onClick={() => select(i)}
              onPointerEnter={(e) => {
                if (e.pointerType !== "mouse") return;
                setArmed(true);
                setPreview(i);
              }}
              onFocus={() => setArmed(true)}
              className={`min-h-9 border px-2.5 font-mono text-xs transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${
                i === active
                  ? "border-[#81a1c1]/60 bg-[#81a1c1]/15 text-[#a9c4de]"
                  : "border-white/10 text-gray-400 hover:border-white/25 hover:text-gray-200"
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
      )}

      {shot.caption && (
        <p className="min-h-[2.75rem] text-sm leading-relaxed text-gray-400" aria-live="polite">
          {shot.caption}
        </p>
      )}
    </div>
  );
}
