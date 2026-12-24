"use client";

import { Maximize2, Minimize2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { plateSrc } from "../../../api/scrandle/_lib/bucket";
import { ACCENT } from "../../data";
import { useFullView } from "../hooks/useFullView";
import { useWeeklyProgress } from "../hooks/useWeeklyProgress";
import {
  answer,
  type Side,
  type WeeklyPlate,
  type WeeklyPuzzle,
} from "../types";
import { PhotoPair } from "./PhotoPair";
import { PhotoViewer } from "./PhotoViewer";
import { LOSS, Plate, WIN } from "./Plate";
import { Summary } from "./Summary";

interface WeeklyGameProps {
  puzzle: WeeklyPuzzle;
}

/**
 * The game: one pair at a time, pick the plate the channel rated higher, see
 * the ratings, move on. Ten of those and a score.
 *
 * Picks live in localStorage against the puzzle's number, so closing the tab
 * half way through picks up where it left off, a finished puzzle stays
 * finished, and a pick cannot be taken back by reloading. Coming back to a
 * finished one says so, and earlier puzzles' scores are kept alongside.
 *
 * There are two layouts: the default, where the pair covers the whole screen
 * with the controls laid over it, and an ordinary page.
 */
export function WeeklyGame({ puzzle }: WeeklyGameProps) {
  const total = puzzle.rounds.length;
  const answers = useMemo(() => puzzle.rounds.map(answer), [puzzle]);
  const { picks, pick, past } = useWeeklyProgress(puzzle.number, answers);

  // Whether a pick was made on this visit. A finished puzzle without one was
  // finished some other time, which is worth telling the player.
  const [playedNow, setPlayedNow] = useState(false);

  const { full, toggle } = useFullView();
  const [viewing, setViewing] = useState<WeeklyPlate | null>(null);

  // The round on screen. Null means "the first one not answered yet", which is
  // where a reload should land; it is pinned to a number only while a reveal
  // is being looked at, so answering does not yank the pair away.
  const [pinned, setPinned] = useState<number | null>(null);
  const index = pinned ?? picks.length;

  const score = picks.filter(
    (side, i) => side === answer(puzzle.rounds[i])
  ).length;

  const finished = index >= total;
  const round = finished ? null : puzzle.rounds[index];
  const picked: Side | undefined = picks[index];
  const correct = round ? answer(round) : null;

  const choose = (side: Side) => {
    if (picked !== undefined) return;
    setPinned(index);
    setPlayedNow(true);
    pick(side);
  };

  // The header lies on top of the photographs only while a pair is filling the
  // screen; the score is a page that scrolls in either layout.
  const overlaid = full && round !== null;

  // A pair stays hidden until both of its photographs have loaded, so fetch the
  // next one while this one is being looked at.
  const upcoming = overlaid ? puzzle.rounds[index + 1] : undefined;
  useEffect(() => {
    if (!upcoming) return;
    for (const plate of [upcoming.a, upcoming.b]) {
      new window.Image().src = plateSrc(plate.image, "large");
    }
  }, [upcoming]);

  const verdict = round ? (
    <span
      className="text-lg font-bold"
      style={{ color: picked === correct ? WIN : LOSS }}
    >
      {picked === correct ? "Right" : "Wrong"}
      <span
        className={`ml-2 font-mono text-xs font-normal ${overlaid ? "text-gray-300" : "text-gray-500"}`}
      >
        {Math.abs(round.a.rating - round.b.rating)} points in it
      </span>
    </span>
  ) : null;

  const next = (
    <button
      type="button"
      autoFocus
      onClick={() => setPinned(null)}
      className={`font-mono text-xs uppercase tracking-widest px-4 py-3 transition-colors cursor-pointer ${
        overlaid ? "bg-[#0a0a0a] hover:bg-[#2a2a2a]" : "hover:bg-white/10"
      }`}
      style={{
        color: "#ededed",
        border: "1px solid rgba(255,255,255,0.25)",
      }}
    >
      {index + 1 >= total ? "See your score" : "Next"} &rarr;
    </button>
  );

  return (
    <div
      className={overlaid ? "relative h-dvh overflow-hidden" : "min-h-screen"}
      style={{ backgroundColor: "#0a0a0a" }}
    >
      <header
        className={`top-0 z-30 ${overlaid ? "absolute inset-x-0" : "sticky"}`}
        style={
          overlaid
            ? {
                background:
                  "linear-gradient(to bottom, rgba(0,0,0,0.8), rgba(0,0,0,0))",
              }
            : {
                background: "rgba(10,10,10,0.82)",
                borderBottom: "1px solid rgba(255,255,255,0.08)",
                backdropFilter: "blur(12px)",
                WebkitBackdropFilter: "blur(12px)",
              }
        }
      >
        <div
          className={`px-4 py-3 flex items-center justify-between gap-4 ${full ? "" : "max-w-4xl mx-auto"}`}
        >
          <Link
            href="/"
            aria-label="benadams.dev"
            className={`text-xs transition-colors font-mono shrink-0 ${
              overlaid
                ? "text-gray-200 hover:text-white"
                : "text-gray-500 hover:text-gray-300"
            }`}
          >
            &larr;<span className="hidden sm:inline"> benadams.dev</span>
          </Link>

          <ol className="flex items-center gap-1" aria-label="Rounds">
            {puzzle.rounds.map((each, i) => {
              const side = picks[i];
              const color =
                side === undefined
                  ? overlaid ? "rgba(255,255,255,0.35)" : "rgba(255,255,255,0.08)"
                  : side === answer(each)
                    ? WIN
                    : LOSS;
              return (
                <li
                  key={i}
                  className="w-3 h-3 sm:w-4 sm:h-4"
                  style={{
                    backgroundColor: color,
                    outline: i === index ? "1px solid #ededed" : "none",
                    outlineOffset: 2,
                  }}
                  aria-label={
                    side === undefined
                      ? `Round ${i + 1}: not played`
                      : `Round ${i + 1}: ${side === answer(each) ? "right" : "wrong"}`
                  }
                />
              );
            })}
          </ol>

          <div className="flex items-center gap-3 shrink-0">
            <span
              className={`font-mono text-xs tabular-nums ${overlaid ? "text-gray-200" : "text-gray-400"}`}
            >
              {score}/{total}
            </span>
            <button
              type="button"
              onClick={toggle}
              aria-pressed={full}
              aria-label="Full screen"
              title="Full screen"
              className={`-my-2 -mr-2 p-2 transition-colors cursor-pointer hover:text-white focus-visible:outline-2 focus-visible:outline-white ${
                overlaid ? "text-gray-200" : "text-gray-400"
              }`}
            >
              {full ? (
                <Minimize2 size={18} aria-hidden="true" />
              ) : (
                <Maximize2 size={18} aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      </header>

      {overlaid && round ? (
        <main className="h-full">
          <h1 className="sr-only">
            Scrandle #{puzzle.number}: which plate did the channel rate higher?
          </h1>
          <PhotoPair
            key={index}
            round={round}
            picked={picked}
            onPick={choose}
            onOpen={setViewing}
            clearCorner={picked !== undefined}
            priority={index === 0}
            className="h-full"
          />
          <div
            className="absolute bottom-0 right-0 z-10 flex flex-col items-end gap-2 p-3"
            aria-live="polite"
          >
            {picked !== undefined ? (
              <>
                {verdict}
                {next}
              </>
            ) : null}
          </div>
        </main>
      ) : (
        <main className={`px-4 pt-8 pb-16 ${full ? "" : "max-w-4xl mx-auto"}`}>
          <div className="max-w-4xl mx-auto flex items-baseline justify-between gap-4 mb-6">
            <h1 className="text-3xl md:text-4xl font-bold text-white tracking-tight">
              Scrandle{" "}
              <span style={{ color: ACCENT }}>#{puzzle.number}</span>
            </h1>
            {round ? (
              <span className="font-mono text-[10px] uppercase tracking-widest text-gray-500">
                Round {index + 1} of {total}
              </span>
            ) : null}
          </div>

          {round && correct ? (
            <>
              <p className="text-sm md:text-base text-gray-400 mb-4">
                Which plate did the channel rate higher?
              </p>

              <div className="grid grid-cols-2 gap-2 sm:gap-3">
                {(["a", "b"] as const).map((side) => (
                  <Plate
                    key={`${index}-${side}`}
                    plate={round[side]}
                    label={side === "a" ? "1" : "2"}
                    reveal={
                      picked === undefined
                        ? null
                        : { higher: correct === side, picked: picked === side }
                    }
                    onPick={() => choose(side)}
                    onOpen={() => setViewing(round[side])}
                    priority={index === 0}
                  />
                ))}
              </div>

              <div
                className="mt-4 flex items-center justify-between gap-4 min-h-[3rem]"
                aria-live="polite"
              >
                {picked === undefined ? (
                  <span className="font-mono text-[10px] uppercase tracking-widest text-gray-600">
                    Pick one
                  </span>
                ) : (
                  <>
                    {verdict}
                    {next}
                  </>
                )}
              </div>
            </>
          ) : (
            <Summary
              puzzle={puzzle}
              picks={picks}
              score={score}
              past={past}
              returning={!playedNow}
              full={full}
              onOpen={setViewing}
            />
          )}
        </main>
      )}

      {viewing ? (
        <PhotoViewer plate={viewing} onClose={() => setViewing(null)} />
      ) : null}
    </div>
  );
}
