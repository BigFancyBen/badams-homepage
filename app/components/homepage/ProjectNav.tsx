"use client";

import { useEffect, useRef, useState } from "react";

export interface NavItem {
  /** The id of the section this links to. */
  id: string;
  label: string;
}

/**
 * The project index: a column beside the page on wide screens, a bar stuck to the top on narrow
 * ones. Plain anchor links, so it works before (and without) any script; the script only marks
 * the section being read and keeps its link in sight in the bar.
 */
export function ProjectNav({ items }: { items: NavItem[] }) {
  const [active, setActive] = useState<string | null>(null);
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    const sections = items
      .map((item) => document.getElementById(item.id))
      .filter((el): el is HTMLElement => el !== null);
    /* A thin band a third of the way down the viewport: the section crossing it is the one being read. */
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) if (entry.isIntersecting) setActive(entry.target.id);
      },
      { rootMargin: "-30% 0px -69% 0px" },
    );
    sections.forEach((section) => observer.observe(section));
    return () => observer.disconnect();
  }, [items]);

  useEffect(() => {
    const list = listRef.current;
    if (!list || !active || list.scrollWidth <= list.clientWidth) return;
    const link = list.querySelector<HTMLElement>(`a[href="#${active}"]`);
    if (!link) return;
    list.scrollTo({ left: link.offsetLeft - (list.clientWidth - link.offsetWidth) / 2, behavior: "smooth" });
  }, [active]);

  return (
    <nav
      aria-label="Projects"
      className="sticky top-0 z-20 border-b border-white/10 bg-[#0a0a0a]/95 lg:static lg:border-0 lg:bg-transparent"
    >
      <ul
        ref={listRef}
        className="relative flex overflow-x-auto px-1.5 [scrollbar-width:none] lg:block lg:overflow-visible lg:px-0 [&::-webkit-scrollbar]:hidden"
      >
        {items.map((item) => {
          const current = item.id === active;
          return (
            <li key={item.id} className="shrink-0">
              <a
                href={`#${item.id}`}
                aria-current={current ? "location" : undefined}
                className={`block whitespace-nowrap border-b-2 px-2.5 py-3 text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white lg:border-b-0 lg:border-l-2 lg:py-1.5 lg:pl-3.5 ${
                  current
                    ? "border-[#81a1c1] text-white"
                    : "border-transparent text-gray-400 hover:text-gray-100 lg:border-white/10 lg:hover:border-white/40"
                }`}
              >
                {item.label}
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
