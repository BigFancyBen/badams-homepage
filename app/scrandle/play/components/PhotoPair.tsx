"use client";

import Image from "next/image";
import { useState, useSyncExternalStore } from "react";
import { plateSrc } from "../../../api/scrandle/_lib/bucket";
import { answer, type Side, type WeeklyPlate, type WeeklyRound } from "../types";
import { LOSS, plateLabel, WIN } from "./Plate";

interface PhotoPairProps {
  round: WeeklyRound;
  /** Undefined until this round has been answered. */
  picked: Side | undefined;
  onPick?: (side: Side) => void;
  onOpen: (plate: WeeklyPlate) => void;
  /** Keep the second caption out of the bottom right corner. */
  clearCorner?: boolean;
  priority?: boolean;
  className?: string;
}

/** Width over height of an upright phone photograph, which most of them are. */
const UPRIGHT = 3 / 4;

const SIDES = ["a", "b"] as const;

function subscribeToResize(callback: () => void): () => void {
  window.addEventListener("resize", callback);
  return () => window.removeEventListener("resize", callback);
}

function useScreenRatio(): number {
  return useSyncExternalStore(
    subscribeToResize,
    () => window.innerWidth / window.innerHeight,
    () => 1
  );
}

/**
 * Two photographs filling whatever box they are given, with everything else
 * laid over them.
 *
 * The box is split so that as little as possible is cropped: side by side or
 * stacked, whichever suits the screen, with each photograph getting room in
 * proportion to its own shape. Side by side the pair is `a + b` wide for its
 * height, and stacked it is `ab / (a + b)`; the screen is equally far from
 * both when its own ratio is the square root of `ab`.
 *
 * The shapes are only known once the photographs have loaded, so neither is
 * shown until both have. Otherwise the split would move under the player.
 */
export function PhotoPair({
  round,
  picked,
  onPick,
  onOpen,
  clearCorner,
  priority,
  className = "",
}: PhotoPairProps) {
  const screen = useScreenRatio();
  const [ratios, setRatios] = useState<Partial<Record<Side, number>>>({});
  const ready = ratios.a !== undefined && ratios.b !== undefined;
  const shape = { a: ratios.a ?? UPRIGHT, b: ratios.b ?? UPRIGHT };
  const sideBySide = screen > Math.sqrt(shape.a * shape.b);
  const correct = answer(round);

  const measured = (side: Side, ratio: number) =>
    setRatios((current) => ({ ...current, [side]: ratio || UPRIGHT }));

  return (
    <div
      className={`flex gap-0.5 ${sideBySide ? "flex-row" : "flex-col"} ${className}`}
    >
      {SIDES.map((side) => {
        const plate = round[side];
        const label = side === "a" ? "1" : "2";
        const [x, y] = plate.focus ?? [0.5, 0.5];
        const higher = side === correct;
        const revealed = picked !== undefined;
        const grow = 100 * (sideBySide ? shape[side] : 1 / shape[side]);

        return (
          <button
            key={side}
            type="button"
            onClick={(event) => {
              if (!revealed) onPick?.(side);
              // The second half of a double click on a pick is not a request
              // to enlarge it.
              else if (event.detail < 2) onOpen(plate);
            }}
            aria-label={plateLabel(plate, label, revealed)}
            className={`group relative min-w-0 min-h-0 overflow-hidden text-left ${
              revealed ? "cursor-zoom-in" : "cursor-pointer"
            }`}
            style={{ flex: `${grow} 1 0%`, backgroundColor: "#111111" }}
          >
            <Image
              src={plateSrc(plate.image, "large")}
              alt={plate.name || "A plate of food"}
              fill
              priority={priority}
              unoptimized
              onLoad={({ currentTarget: image }) =>
                measured(side, image.naturalWidth / image.naturalHeight)
              }
              onError={() => measured(side, UPRIGHT)}
              className="object-cover transition-opacity duration-300"
              style={{
                objectPosition: `${x * 100}% ${y * 100}%`,
                opacity: !ready ? 0 : revealed && !higher ? 0.45 : 1,
              }}
            />

            <span
              className={`absolute inset-x-0 bottom-0 flex items-end gap-3 p-3 pt-16 ${
                clearCorner && side === "b" ? "pr-40 sm:pr-48" : ""
              }`}
              style={{
                background:
                  "linear-gradient(to top, rgba(0,0,0,0.85), rgba(0,0,0,0))",
              }}
            >
              <span
                className="shrink-0 px-2.5 py-1 font-mono text-sm font-bold"
                style={{ backgroundColor: "rgba(10,10,10,0.82)", color: "#ededed" }}
              >
                {label}
              </span>
              <span className="min-w-0 flex flex-col items-start gap-0.5">
                {picked === side ? (
                  <span
                    className="px-2 py-0.5 font-mono text-[10px] uppercase tracking-widest font-bold"
                    style={{
                      backgroundColor: higher ? WIN : LOSS,
                      color: "#0a0a0a",
                    }}
                  >
                    Your pick
                  </span>
                ) : null}
                {revealed ? (
                  <>
                    <span
                      className="text-3xl font-bold tabular-nums"
                      style={{ color: higher ? WIN : "#ededed" }}
                    >
                      {plate.rating}
                    </span>
                    <span className="max-w-full font-mono text-[10px] uppercase tracking-widest text-gray-300 truncate">
                      {plate.chef}
                    </span>
                  </>
                ) : null}
                <span className="text-sm text-gray-100 leading-snug line-clamp-2">
                  {plate.name}
                </span>
              </span>
            </span>

            {/* Drawn over the photograph, which would cover an outline. */}
            <span
              className={`absolute inset-0 border-2 border-transparent group-focus-visible:border-white ${
                revealed ? "" : "group-hover:border-white/60"
              }`}
              style={revealed && higher ? { borderColor: WIN } : undefined}
            />
          </button>
        );
      })}
    </div>
  );
}
