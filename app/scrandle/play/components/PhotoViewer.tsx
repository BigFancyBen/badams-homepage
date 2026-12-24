"use client";

import { X } from "lucide-react";
import Image from "next/image";
import { useEffect, useRef } from "react";
import { plateSrc } from "../../../api/scrandle/_lib/bucket";
import type { WeeklyPlate } from "../types";

interface PhotoViewerProps {
  plate: WeeklyPlate;
  onClose: () => void;
}

/**
 * One photograph, whole, as large as the screen allows. A native modal dialog,
 * so Esc, the focus trap and handing focus back are the browser's job. A click
 * anywhere closes it.
 */
export function PhotoViewer({ plate, onClose }: PhotoViewerProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const name = plate.name || "A plate of food";

  useEffect(() => {
    const dialog = ref.current;
    const root = document.documentElement;
    const overflow = root.style.overflow;
    root.style.overflow = "hidden";
    dialog?.showModal();
    return () => {
      root.style.overflow = overflow;
      dialog?.close();
    };
  }, []);

  return (
    <dialog
      ref={ref}
      aria-label={name}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        // The second half of the double click that opened it.
        if (event.detail < 2) onClose();
      }}
      className="m-0 w-screen h-dvh max-w-none max-h-none cursor-zoom-out flex-col open:flex"
      style={{ backgroundColor: "#0a0a0a", color: "#ededed" }}
    >
      <div className="relative flex-1 min-h-0">
        {/* The tile's copy is already in the cache, so it stands in while the
            large one arrives over the top of it. */}
        <Image
          src={plateSrc(plate.image)}
          alt=""
          fill
          unoptimized
          className="object-contain"
        />
        <Image
          src={plateSrc(plate.image, "large")}
          alt={name}
          fill
          unoptimized
          loading="eager"
          className="object-contain"
        />
      </div>

      <div className="flex items-baseline gap-3 px-4 py-3">
        <span className="text-xl font-bold tabular-nums">{plate.rating}</span>
        <span className="min-w-0 text-sm text-gray-300 truncate">{plate.name}</span>
        <span className="ml-auto min-w-0 font-mono text-[10px] uppercase tracking-widest text-gray-400 truncate">
          {plate.chef}
        </span>
      </div>

      <button
        type="button"
        aria-label="Close"
        className="absolute top-2 right-2 p-3 cursor-pointer focus-visible:outline-2 focus-visible:outline-white"
        style={{ backgroundColor: "rgba(10,10,10,0.82)" }}
      >
        <X size={20} aria-hidden="true" />
      </button>
    </dialog>
  );
}
