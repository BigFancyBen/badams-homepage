import type { Metadata, Viewport } from "next";
import { Fragment, type ReactNode } from "react";
import { JsonLd } from "./components/JsonLd";
import { DiscordFeed } from "./components/homepage/DiscordFeed";
import { Gallery, type Shot } from "./components/homepage/Gallery";
import { HeroSection } from "./components/homepage/HeroSection";
import { sizedExhibits } from "./components/museum-lite/exhibitSizes";
import { MuseumLite } from "./components/museum-lite/MuseumLite";
import { ParticleField } from "./components/homepage/ParticleField";
import { ActionLink, Details, Features, Project, Prose, Stack } from "./components/homepage/Project";
import { ProjectNav, type NavItem } from "./components/homepage/ProjectNav";
import { SceneViewer } from "./components/homepage/SceneViewer";
import {
  HOBBIT_HOUSE,
  MFRS,
  OATHKEEP,
  PROGNOSTICATOR_CARD,
  PROGNOSTICATOR_SCREENSHOTS,
  PROJECT_ORDER,
  RADIANCE_SCREENSHOTS,
  SCENES,
  SCRANBOT,
  SCRANBOT_SHOTS,
  SCRANDLE,
  SCRANDLE_SHOTS,
  SECTION_COPY,
  SMALL_PROJECTS,
  SMALL_PROJECTS_TITLE,
  TESTQ,
  YUT_HUT,
  YUT_POST,
  YUT_SHOTS,
  type SectionId,
} from "./components/homepage/projects";
import { AUTHOR, homeJsonLd } from "./site";

/* Set here and not in the root layout, where every page without a canonical
   of its own would inherit a claim to be the homepage. */
export const metadata: Metadata = { alternates: { canonical: "/" } };

export const viewport: Viewport = { themeColor: "#06070a" };

/** The project index, in page order (PROJECT_ORDER, which the museum follows too). Each id is a section below. */
const NAV: NavItem[] = PROJECT_ORDER.map((id) => ({ id, label: id === "more" ? SMALL_PROJECTS_TITLE : SECTION_COPY[id].title }));

const PROFILE_LINKS = [{ label: "GitHub", href: AUTHOR.sameAs[0] }];

const TEXT_LINK =
  "inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-white underline decoration-white/30 underline-offset-4 transition-colors hover:decoration-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white";

const OATHKEEP_SHOTS: Shot[] = [...OATHKEEP.fights, ...OATHKEEP.screens];

const PROGNOSTICATOR_SHOTS: Shot[] = PROGNOSTICATOR_SCREENSHOTS.map((s) => ({
  src: s.src,
  label: s.label,
  caption: s.description,
  alt: `Prognosticator's ${s.label} screen`,
}));

/**
 * A project section: its heading, then what is passed in (its pictures), then its text. The words are
 * its entry in SECTION_COPY, which the museum's details panel reads too, so they are not passed here.
 */
function Section({ id, details = true, children }: { id: Exclude<SectionId, "more">; details?: boolean; children: ReactNode }) {
  const copy = SECTION_COPY[id];
  const text = copy.description || copy.features || copy.tags || copy.links;
  return (
    <Project id={id} title={copy.title} status={copy.status} lede={copy.lede}>
      {children}
      {details && text && <Details description={copy.description} features={copy.features} tags={copy.tags} links={copy.links} />}
    </Project>
  );
}

/**
 * The page's sections, by id. They are laid out in PROJECT_ORDER, which the index and the museum's
 * hall follow too: to move a project, move its id there.
 */
const SECTIONS: Record<(typeof PROJECT_ORDER)[number], ReactNode> = {
  mfrs: (
    <Section id="mfrs">
      <Gallery shots={MFRS.shots} label={`${MFRS.title} screenshots`} chips={false} />
    </Section>
  ),
  prognosticator: (
    <Section id="prognosticator">
      <Gallery
        shots={PROGNOSTICATOR_SHOTS}
        label={`${PROGNOSTICATOR_CARD.title} screens`}
        aspect="1280 / 840"
        fit="contain"
        background="#1a1a2e"
      />
    </Section>
  ),
  warehouse: (
    <Section id="warehouse">
      <SceneViewer scenes={SCENES} />
    </Section>
  ),
  testq: (
    <Section id="testq">
      {/* eslint-disable-next-line @next/next/no-img-element -- committed at display size */}
      <img
        src={TESTQ.image.src}
        alt={TESTQ.image.alt}
        width={TESTQ.image.width}
        height={TESTQ.image.height}
        loading="lazy"
        decoding="async"
        className="h-auto w-full border border-white/10"
      />
    </Section>
  ),
  scrandle: (
    <Section id="scrandle">
      <Gallery shots={SCRANDLE_SHOTS} label={`${SCRANDLE.title} screenshots`} aspect="16 / 10" />
    </Section>
  ),
  scranbot: (
    <Section id="scranbot">
      <div className="max-w-[44rem]">
        <Gallery shots={SCRANBOT_SHOTS} label={`${SCRANBOT.title} cards`} aspect="5 / 3" fit="contain" background="#313338" />
      </div>
    </Section>
  ),
  "yut-hut": (
    <Section id="yut-hut">
      <div className="grid items-start gap-6 md:grid-cols-2">
        <DiscordFeed botName={YUT_HUT.title} messages={[YUT_POST]} />
        <Gallery shots={YUT_SHOTS} label={`${YUT_HUT.title} cards`} aspect="4 / 3" fit="contain" background="#313338" />
      </div>
    </Section>
  ),
  "hobbit-house": (
    <Section id="hobbit-house">
      <ul
        tabIndex={0}
        aria-label={`${HOBBIT_HOUSE.title} screens`}
        className="flex snap-x gap-3 overflow-x-auto pb-3 [scrollbar-color:#4b5563_transparent] [scrollbar-width:thin] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
      >
        {RADIANCE_SCREENSHOTS.map((s) => (
          <li key={s.src} className="w-40 shrink-0 snap-start sm:w-48">
            <figure>
              {/* eslint-disable-next-line @next/next/no-img-element -- committed at display size */}
              <img
                src={s.src}
                alt={`${HOBBIT_HOUSE.title} on a phone: ${s.label.toLowerCase()}`}
                width={560}
                height={1267}
                loading="lazy"
                decoding="async"
                className="h-auto w-full border border-white/10"
              />
              <figcaption className="mt-2 font-mono text-xs text-gray-400">{s.label}</figcaption>
            </figure>
          </li>
        ))}
      </ul>
    </Section>
  ),
  more: (
    <section id="more" aria-labelledby="more-title" className="scroll-mt-12 border-t border-white/10 py-12 lg:scroll-mt-0 lg:py-16">
      <h2 id="more-title" className="mb-8 text-2xl font-semibold tracking-tight text-white md:text-3xl">
        {SMALL_PROJECTS_TITLE}
      </h2>
      <div className="grid gap-x-6 gap-y-10 sm:grid-cols-2 xl:grid-cols-3">
        {SMALL_PROJECTS.map((p) => {
          const picture = (
            // eslint-disable-next-line @next/next/no-img-element -- committed at display size
            <img
              src={p.image.src}
              alt={p.image.alt}
              width={p.image.width}
              height={p.image.height}
              loading="lazy"
              decoding="async"
              className={`h-full w-full ${p.image.width < 640 ? "object-contain p-4" : "object-cover object-top"}`}
            />
          );
          const frame = "block aspect-[16/10] overflow-hidden border border-white/10 bg-[#141414]";
          return (
            <article key={p.id} id={p.id} className="flex scroll-mt-16 flex-col lg:scroll-mt-6">
              {p.href ? (
                <a
                  href={p.href}
                  className={`${frame} transition-colors hover:border-white/40`}
                  tabIndex={-1}
                  aria-hidden="true"
                  {...(p.href.startsWith("http") ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                >
                  {picture}
                </a>
              ) : (
                <div className={frame}>{picture}</div>
              )}
              <h3 className="mt-3 font-semibold text-white">{p.title}</h3>
              <p className="mt-1 text-[0.9375rem] leading-relaxed text-gray-400">{p.description}</p>
              <div className="mt-2">
                <Stack tags={p.tags} />
              </div>
              {p.href && p.linkLabel && (
                <div className="mt-auto pt-1">
                  <ActionLink href={p.href} label={p.linkLabel} className={TEXT_LINK} />
                </div>
              )}
            </article>
          );
        })}
      </div>
    </section>
  ),
  oathkeep: (
    <Section id="oathkeep" details={false}>
      <div className="grid gap-x-12 gap-y-6 md:grid-cols-[minmax(0,19rem)_minmax(0,1fr)]">
        <div className="mx-auto w-full max-w-[19rem]">
          <Gallery shots={OATHKEEP_SHOTS} label={`${OATHKEEP.title} screenshots`} aspect="9 / 16" />
        </div>
        <div className="flex flex-col gap-6">
          <Prose>{SECTION_COPY.oathkeep.description}</Prose>
          <Features items={SECTION_COPY.oathkeep.features ?? []} />
          <Stack tags={SECTION_COPY.oathkeep.tags ?? []} />
        </div>
      </div>
    </Section>
  ),
};

export default function Home() {
  return (
    /* Clipped sideways, not hidden: a hidden overflow here would stop the index from sticking. */
    <div className="relative overflow-x-clip">
      <JsonLd data={homeJsonLd()} />
      <ParticleField />

      <header>
        <HeroSection />
      </header>

      {/* The hero's arrow scrolls here: the museum, running by itself until the visitor steps in. */}
      <MuseumLite embedded exhibits={sizedExhibits()} />

      <div
        id="projects"
        className="relative z-10 mx-auto max-w-[88rem] lg:grid lg:grid-cols-[16rem_minmax(0,1fr)] lg:gap-x-14 lg:px-10 xl:gap-x-20"
      >
        {/* A column that stays put on wide screens. On narrow ones it dissolves, so the project
            index sticks to the top of the page by itself. */}
        <div className="contents lg:sticky lg:top-0 lg:block lg:h-svh lg:self-start lg:overflow-y-auto lg:py-16">
          <ProjectNav items={NAV} />
        </div>

      <main className="min-w-0 max-w-[60rem] px-4 lg:px-0">
        {PROJECT_ORDER.map((id) => (
          <Fragment key={id}>{SECTIONS[id]}</Fragment>
        ))}

        <footer className="flex items-center justify-between border-t border-white/10 py-8 text-sm text-gray-500">
          <span>{AUTHOR.name}</span>
          <ul className="flex gap-x-5">
            {PROFILE_LINKS.map((link) => (
              <li key={link.href}>
                <a
                  href={link.href}
                  className="underline decoration-white/20 underline-offset-4 transition-colors hover:text-gray-200"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
        </footer>
      </main>
      </div>
    </div>
  );
}
