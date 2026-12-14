import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { JsonLd } from "./components/JsonLd";
import { DiscordFeed } from "./components/homepage/DiscordFeed";
import { Gallery, type Shot } from "./components/homepage/Gallery";
import { ActionLink, Details, Features, Project, Prose, Stack } from "./components/homepage/Project";
import { ProjectNav, type NavItem } from "./components/homepage/ProjectNav";
import { SceneViewer } from "./components/homepage/SceneViewer";
import {
  HOBBIT_HOUSE,
  INTRO,
  MFRS,
  MFRS_LINKS,
  MUSEUM,
  OATHKEEP,
  PROGNOSTICATOR_CARD,
  PROGNOSTICATOR_SCREENSHOTS,
  RADIANCE_SCREENSHOTS,
  SCENES,
  SCRANBOT,
  SCRANBOT_SHOTS,
  SCRANDLE,
  SCRANDLE_SHOTS,
  SMALL_PROJECTS,
  SUMMARIES,
  TESTQ,
  TESTQ_LINK,
  VISUALIZER_SCENES,
  YUT_HUT,
  YUT_POST,
  YUT_SHOTS,
} from "./components/homepage/projects";
import { DOWNLOAD_MB } from "./components/museum/constants";
import { AUTHOR, homeJsonLd } from "./site";

/* Set here and not in the root layout, where every page without a canonical
   of its own would inherit a claim to be the homepage. */
export const metadata: Metadata = { alternates: { canonical: "/" } };

export const viewport: Viewport = { themeColor: "#0a0a0a" };

/** The project index, in page order. Each id is a section below. */
const NAV: NavItem[] = [
  { id: "mfrs", label: MFRS.title },
  { id: "oathkeep", label: OATHKEEP.title },
  { id: "prognosticator", label: PROGNOSTICATOR_CARD.title },
  /* The museum's Warehouse exhibit links to /#warehouse, so the scenes keep that id. */
  { id: "warehouse", label: VISUALIZER_SCENES.title },
  { id: "testq", label: TESTQ.title },
  { id: "scrandle", label: SCRANDLE.title },
  { id: "scranbot", label: SCRANBOT.title },
  { id: "yut-hut", label: YUT_HUT.title },
  { id: "hobbit-house", label: HOBBIT_HOUSE.title },
  { id: "more", label: "Smaller projects" },
  { id: "museum", label: MUSEUM.title },
];

const PROFILE_LINKS = [
  { label: "GitHub", href: AUTHOR.sameAs[0] },
  { label: "itch.io", href: AUTHOR.sameAs[1] },
];

const TEXT_LINK =
  "inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-white underline decoration-white/30 underline-offset-4 transition-colors hover:decoration-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white";

const OATHKEEP_SHOTS: Shot[] = [...OATHKEEP.fights, ...OATHKEEP.screens];

const PROGNOSTICATOR_SHOTS: Shot[] = PROGNOSTICATOR_SCREENSHOTS.map((s) => ({
  src: s.src,
  label: s.label,
  caption: s.description,
  alt: `Prognosticator's ${s.label} screen`,
}));

export default function Home() {
  return (
    <div className="mx-auto max-w-[88rem] lg:grid lg:grid-cols-[16rem_minmax(0,1fr)] lg:gap-x-14 lg:px-10 xl:gap-x-20">
      <JsonLd data={homeJsonLd()} />

      {/* A column that stays put on wide screens. On narrow ones it dissolves, so the header
          scrolls away and the project index sticks to the top of the page by itself. */}
      <div className="contents lg:sticky lg:top-0 lg:flex lg:h-svh lg:flex-col lg:gap-8 lg:self-start lg:overflow-y-auto lg:py-16">
        <header className="px-4 pb-6 pt-10 lg:p-0">
          <h1 className="text-3xl font-semibold tracking-tight text-white">{AUTHOR.name}</h1>
          <p className="mt-3 max-w-[46ch] text-[0.9375rem] leading-relaxed text-gray-400">{INTRO}</p>
          <ul className="mt-2 flex flex-wrap gap-x-5">
            {PROFILE_LINKS.map((link) => (
              <li key={link.href}>
                <a href={link.href} className={TEXT_LINK} target="_blank" rel="noopener noreferrer">
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
        </header>
        <ProjectNav items={NAV} />
      </div>

      <main className="min-w-0 max-w-[60rem] px-4 lg:px-0">
        <Project id="mfrs" title={MFRS.title} status={MFRS.kicker} lede={MFRS.tagline}>
          <Gallery shots={MFRS.shots} label={`${MFRS.title} screenshots`} eager />
          <Details
            description={MFRS.description}
            features={MFRS.features}
            tags={MFRS.tags}
            links={[MFRS_LINKS.river, MFRS_LINKS.itch]}
          />
        </Project>

        <Project id="oathkeep" title={OATHKEEP.title} status={OATHKEEP.kicker} lede={OATHKEEP.tagline}>
          <div className="grid gap-x-12 gap-y-6 md:grid-cols-[minmax(0,19rem)_minmax(0,1fr)]">
            <div className="mx-auto w-full max-w-[19rem]">
              <Gallery shots={OATHKEEP_SHOTS} label={`${OATHKEEP.title} screenshots`} aspect="9 / 16" />
            </div>
            <div className="flex flex-col gap-6">
              <Prose>{OATHKEEP.description}</Prose>
              <Features items={OATHKEEP.features} />
              <Stack tags={OATHKEEP.tags} />
            </div>
          </div>
        </Project>

        <Project id="prognosticator" title={PROGNOSTICATOR_CARD.title} lede={SUMMARIES.prognosticator}>
          <Gallery
            shots={PROGNOSTICATOR_SHOTS}
            label={`${PROGNOSTICATOR_CARD.title} screens`}
            aspect="1280 / 840"
            fit="contain"
            background="#1a1a2e"
          />
          <Details tags={PROGNOSTICATOR_CARD.tags} />
        </Project>

        <Project id="warehouse" title={VISUALIZER_SCENES.title} lede={VISUALIZER_SCENES.description}>
          <SceneViewer scenes={SCENES} />
        </Project>

        <Project id="testq" title={TESTQ.title} lede={TESTQ.tagline}>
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
          <Details description={TESTQ.description} features={TESTQ.features} tags={TESTQ.tags} links={[TESTQ_LINK]} />
        </Project>

        <Project id="scrandle" title={SCRANDLE.title} lede={SUMMARIES.scrandle}>
          <Gallery shots={SCRANDLE_SHOTS} label={`${SCRANDLE.title} screenshots`} aspect="16 / 10" />
          <Details tags={SCRANDLE.tags} links={SCRANDLE.links} />
        </Project>

        <Project id="scranbot" title={SCRANBOT.title} lede={SUMMARIES.scranbot}>
          <div className="max-w-[44rem]">
            <Gallery shots={SCRANBOT_SHOTS} label={`${SCRANBOT.title} cards`} aspect="5 / 3" fit="contain" background="#313338" />
          </div>
          <Details tags={SCRANBOT.tags} />
        </Project>

        <Project id="yut-hut" title={YUT_HUT.title} lede={SUMMARIES.yutHut}>
          <div className="grid items-start gap-6 md:grid-cols-2">
            <DiscordFeed botName={YUT_HUT.title} messages={[YUT_POST]} />
            <Gallery shots={YUT_SHOTS} label={`${YUT_HUT.title} cards`} aspect="4 / 3" fit="contain" background="#313338" />
          </div>
          <Details features={YUT_HUT.features} tags={YUT_HUT.tags} links={[YUT_HUT.rulesLink]} />
        </Project>

        <Project id="hobbit-house" title={HOBBIT_HOUSE.title} lede={SUMMARIES.hobbitHouse}>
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
          <Details tags={HOBBIT_HOUSE.tags} links={[{ label: "Source on GitHub", href: HOBBIT_HOUSE.href }]} />
        </Project>

        <section id="more" aria-labelledby="more-title" className="scroll-mt-12 border-t border-white/10 py-12 lg:scroll-mt-0 lg:py-16">
          <h2 id="more-title" className="mb-8 text-2xl font-semibold tracking-tight text-white md:text-3xl">
            Smaller projects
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

        <Project id="museum" title={MUSEUM.title} lede={MUSEUM.tagline}>
          <Link
            href={MUSEUM.href}
            prefetch={false}
            tabIndex={-1}
            aria-hidden="true"
            className="block border border-white/10 transition-colors hover:border-white/40"
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- one file, already small */}
            <img
              src={MUSEUM.image.src}
              alt={MUSEUM.image.alt}
              width={MUSEUM.image.width}
              height={MUSEUM.image.height}
              loading="lazy"
              decoding="async"
              className="h-auto w-full"
            />
          </Link>
          <Details
            description={`${MUSEUM.description} The download is about ${DOWNLOAD_MB} MB.`}
            tags={MUSEUM.tags}
            links={[{ label: "Enter the museum", href: MUSEUM.href }]}
          />
        </Project>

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
  );
}
