"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type MutableRefObject } from "react";
import { AnimatePresence } from "motion/react";
import { ArrowUpRight, ChevronDown, ChevronLeft, ChevronRight, Info, Menu, Pause, Play, X } from "lucide-react";
import { EXHIBITS } from "./exhibits";
import { FreeRoamButton } from "./FreeRoamButton";
import { LeaveModal } from "./LeaveModal";
import { MuseumDetails, PANEL_MARGIN, PANEL_WIDTH } from "./MuseumDetails";
import { MuseumMenu } from "./MuseumMenu";
import type { MuseumCommand, TourState } from "./museumBridge";

interface Props {
  focusId: string;
  tour: TourState | "";
  /** Free roam (walking) is on; off, the visitor scrolls between the views. */
  free: boolean;
  onToggleFree: () => void;
  /** A touch screen: the scroll hint says swipe. */
  touch: boolean;
  send: (cmd: MuseumCommand) => void;
  /** The exhibits in walking order, when the scene hangs a list of its own (the three.js build); EXHIBITS otherwise. */
  exhibits?: readonly { id: string; title: string; href: string }[];
  /** Filled with a function returning the CSS px the controls and menu cover at the bottom. */
  insetRef: MutableRefObject<() => number>;
  /** Filled with a function returning the CSS px the details panel covers at the right edge (0 on phones). */
  rightInsetRef: MutableRefObject<() => number>;
  /** Filled with a function returning how the art should be framed at an exhibit, as "side,bottom,width,height" in
      CSS px: what the details panel (side) or the folded sheet and icon bar (bottom) will cover once there, whether
      or not they are open yet (nothing for a panel the visitor has closed), and the view's size. Godot builds it
      into the exhibit shots, so the camera lands framed and does not move again when the panel opens; closing or
      reopening the panel slides the shot over. */
  framingRef: MutableRefObject<() => string>;
}

const BTN =
  "flex h-11 w-11 items-center justify-center border border-white/15 bg-black/60 text-gray-200 backdrop-blur hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-white disabled:pointer-events-none disabled:opacity-40";

const FOCUSABLE = "button:not([disabled]), a[href]";

/* Phones: the folded details sheet's height, and the icon bar's before it has mounted (CSS px). */
const SHEET_PEEK_PX = 66;
const NAV_PX = 64;

/* Room for a side panel: not a phone, and not a phone on its side. Narrower or shorter gets the bottom sheet. */
const WIDE_QUERY = "(min-width: 640px) and (min-height: 501px)";
function useWide(): boolean {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia(WIDE_QUERY);
      mq.addEventListener("change", cb);
      return () => mq.removeEventListener("change", cb);
    },
    () => window.matchMedia(WIDE_QUERY).matches,
    () => false,
  );
}

/**
 * The HTML on top of the canvas. The wrapper ignores pointer events so the
 * canvas still gets swipes and taps; only the controls catch them. No text
 * except the one Browse button and the menu's list of titles.
 */
export function MuseumOverlay({ focusId, tour, free, onToggleFree, touch, send, insetRef, rightInsetRef, framingRef, exhibits = EXHIBITS }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuBtnRef = useRef<HTMLButtonElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const openBtnRef = useRef<HTMLButtonElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  /* The details panel: closed by the visitor (x or Esc) it stays closed until they reopen it here. */
  const [detailsClosed, setDetailsClosed] = useState(false);
  const wide = useWide();
  /* The exhibit whose link the visitor asked for; the modal asks before leaving the game. */
  const [leaving, setLeaving] = useState<{ title: string; href: string; resume: boolean } | null>(null);

  useEffect(() => {
    insetRef.current = () => {
      const root = rootRef.current;
      const bottom = bottomRef.current;
      if (!root || !bottom) return 0;
      return Math.max(0, Math.round(root.getBoundingClientRect().bottom - bottom.getBoundingClientRect().top));
    };
    return () => {
      insetRef.current = () => 0;
    };
  }, [insetRef]);

  useEffect(() => {
    framingRef.current = () => {
      const r = rootRef.current?.getBoundingClientRect();
      if (!r) return "";
      /* The icon bar is along the bottom either way: the art is fitted above it. */
      const nav = navRef.current?.getBoundingClientRect().height ?? NAV_PX;
      if (wide) return `${detailsClosed ? 0 : PANEL_WIDTH + PANEL_MARGIN},${Math.round(nav)},${Math.round(r.width)},${Math.round(r.height)}`;
      return `0,${Math.round(nav + (detailsClosed ? 0 : SHEET_PEEK_PX))},${Math.round(r.width)},${Math.round(r.height)}`;
    };
    return () => {
      framingRef.current = () => "";
    };
  }, [framingRef, wide, detailsClosed]);

  /* Move focus into the menu on open; hand it back to the menu button on close. */
  useEffect(() => {
    if (!menuOpen) return;
    const menu = menuRef.current;
    (menu?.querySelector<HTMLElement>('[aria-current="true"]') ?? menu?.querySelector<HTMLElement>(FOCUSABLE))?.focus();
    const btn = menuBtnRef.current;
    return () => btn?.focus({ preventScroll: true });
  }, [menuOpen]);

  const askToLeave = (title: string, href: string) => {
    const resume = tour === "touring";
    if (resume) send("tour:pause");
    setMenuOpen(false);
    setLeaving({ title, href, resume });
  };
  const closeLeave = (stay: boolean) => {
    if (stay && leaving?.resume) send("tour:play");
    setLeaving(null);
    /* After the modal unmounts, hand focus back to the control that opened it. */
    requestAnimationFrame(() => openBtnRef.current?.focus({ preventScroll: true }));
  };

  const onMenuKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      setMenuOpen(false);
      return;
    }
    if (e.key !== "Tab") return;
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  const exhibit = exhibits.find((e) => e.id === focusId);
  const browsing = tour === "touring" || tour === "paused" || tour === "end";
  const playing = tour === "touring";
  /* The details panel follows the camera: only at an exhibit, and only on a tour (not the stage hold). */
  const detailId = browsing && exhibit ? exhibit.id : null;
  /* The two framed shots bracket the exhibits: the stage hold first, the marquee view last. */
  const entries = [
    { id: "stage", title: "Stage", active: focusId === "stage" },
    ...exhibits.map((e) => ({ id: e.id, title: e.title, active: e.id === focusId })),
    { id: "entrance", title: "Entrance", active: tour === "end" },
  ];
  const pad = { paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" };

  return (
    <div ref={rootRef} className="pointer-events-none absolute inset-0 z-10 flex flex-col justify-end">
      {wide && (
        <MuseumDetails
          exhibitId={detailId}
          mode="side"
          closed={detailsClosed}
          onClose={() => setDetailsClosed(true)}
          onOpenLink={askToLeave}
          rightInsetRef={rightInsetRef}
        />
      )}

      <div ref={bottomRef} className="relative flex flex-col">
        {tour === "stage" && (
          <div className="pointer-events-none flex flex-col items-center px-3" style={{ paddingBottom: "max(2rem, calc(env(safe-area-inset-bottom) + 1rem))" }}>
            {!free && (
              <div aria-hidden="true" className="museum-scroll-hint mb-4 flex flex-col items-center text-[11px] font-medium uppercase tracking-[0.2em] text-white/70">
                {touch ? "Swipe up" : "Scroll"}
                <ChevronDown className="mt-0.5 h-4 w-4" />
              </div>
            )}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => send("browse")}
                className="pointer-events-auto h-11 min-w-44 bg-white px-6 text-sm font-bold uppercase tracking-widest text-black transition-colors hover:bg-[#ff2a2a] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
              >
                Browse projects
              </button>
              <div className="pointer-events-auto">
                <FreeRoamButton on={free} onToggle={onToggleFree} />
              </div>
            </div>
          </div>
        )}

        {!wide && (
          <MuseumDetails
            exhibitId={detailId}
            mode="sheet"
            closed={detailsClosed}
            onClose={() => setDetailsClosed(true)}
            onOpenLink={askToLeave}
            suspended={menuOpen}
          />
        )}

        <AnimatePresence>
          {browsing && menuOpen && (
            <MuseumMenu
              key="menu"
              menuRef={menuRef}
              entries={entries}
              onKeyDown={onMenuKey}
              onGo={(id) => {
                send(`goto:${id}`);
                setMenuOpen(false);
              }}
              onSong={() => send("song")}
              onClose={() => setMenuOpen(false)}
              modal={!wide}
            />
          )}
        </AnimatePresence>

        {browsing && (
          <nav ref={navRef} aria-label="Museum navigation" className="pointer-events-auto flex items-center justify-center gap-1 px-3 pt-2" style={pad}>
            <button type="button" className={BTN} aria-label="Previous exhibit" onClick={() => send("prev")}>
              <ChevronLeft className="h-5 w-5" aria-hidden="true" />
            </button>
            <button
              type="button"
              className={BTN}
              aria-label={playing ? "Pause tour" : "Play tour"}
              onClick={() => send(playing ? "tour:pause" : "tour:play")}
            >
              {playing ? <Pause className="h-4 w-4" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}
            </button>
            <button type="button" className={BTN} aria-label="Next exhibit" onClick={() => send("next")}>
              <ChevronRight className="h-5 w-5" aria-hidden="true" />
            </button>
            <button
              ref={menuBtnRef}
              type="button"
              className={BTN}
              aria-label="Project menu"
              aria-haspopup="dialog"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((o) => !o)}
            >
              {menuOpen ? <X className="h-5 w-5" aria-hidden="true" /> : <Menu className="h-5 w-5" aria-hidden="true" />}
            </button>
            <button
              type="button"
              className={BTN}
              aria-label="Project details"
              aria-pressed={!detailsClosed}
              disabled={!exhibit}
              onClick={() => setDetailsClosed((c) => !c)}
            >
              <Info className="h-5 w-5" aria-hidden="true" />
            </button>
            <button
              ref={openBtnRef}
              type="button"
              className={BTN}
              aria-label="Open this project in a new tab"
              aria-haspopup="dialog"
              disabled={!exhibit}
              onClick={() => exhibit && askToLeave(exhibit.title, exhibit.href)}
            >
              <ArrowUpRight className="h-5 w-5" aria-hidden="true" />
            </button>
            <FreeRoamButton on={free} onToggle={onToggleFree} compact />
          </nav>
        )}
      </div>
      {leaving && <LeaveModal title={leaving.title} href={leaving.href} onStay={() => closeLeave(true)} onLeave={() => closeLeave(false)} />}
    </div>
  );
}
