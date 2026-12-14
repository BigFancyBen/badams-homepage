"use client";

import { useState } from "react";
import { Gallery } from "./Gallery";
import { Stack } from "./Project";
import type { Scene } from "./projects";

/**
 * The visualizer scenes: a row of thumbnails picks which scene fills the one big frame.
 * Every scene's description is in the page from the start; only the chosen one is shown.
 */
export function SceneViewer({ scenes }: { scenes: Scene[] }) {
  const [current, setCurrent] = useState(0);
  const scene = scenes[current];

  return (
    <div className="flex flex-col gap-4">
      <div role="group" aria-label="Scenes" className="grid grid-cols-3 gap-2 sm:grid-cols-6">
        {scenes.map((s, i) => (
          <button
            key={s.title}
            type="button"
            aria-pressed={i === current}
            aria-label={s.title}
            onClick={() => setCurrent(i)}
            className={`group flex flex-col border text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${
              i === current ? "border-[#81a1c1]/70" : "border-white/10 hover:border-white/30"
            }`}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- a 320 px thumbnail, committed at that size */}
            <img
              src={s.thumb}
              alt=""
              width={320}
              height={180}
              loading="lazy"
              decoding="async"
              className={`aspect-video w-full object-cover transition-opacity ${i === current ? "opacity-100" : "opacity-60 group-hover:opacity-100"}`}
            />
            <span className={`truncate px-2 py-1.5 font-mono text-xs ${i === current ? "text-[#a9c4de]" : "text-gray-400"}`}>
              {s.short ?? s.title}
            </span>
          </button>
        ))}
      </div>

      <Gallery key={scene.title} shots={scene.shots} label={`${scene.title} shots`} />

      {scenes.map((s, i) => (
        <div key={s.title} hidden={i !== current}>
          <h3 className="text-lg font-semibold text-white">{s.title}</h3>
          <p className="mt-1.5 max-w-[65ch] leading-relaxed text-gray-300">{s.description}</p>
          <div className="mt-3">
            <Stack tags={s.tags} />
          </div>
        </div>
      ))}
    </div>
  );
}
