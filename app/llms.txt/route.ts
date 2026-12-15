import { AUTHOR, INDEXED_PAGES, SITE_DESCRIPTION, SITE_NAME, absoluteUrl } from "../site";
import {
  HOBBIT_HOUSE,
  MFRS,
  OATHKEEP,
  PROGNOSTICATOR_CARD,
  PROGNOSTICATOR_SCREENSHOTS,
  SCENES,
  SCRANBOT,
  SCRANDLE,
  SUMMARIES,
  TESTQ,
  VISUALIZER_SCENES,
  YUT_HUT,
} from "../components/homepage/projects";

/**
 * /llms.txt — the site as one Markdown file, for agents that would rather read
 * than render (https://llmstxt.org). Built from the same list as the sitemap
 * and the same copy as the homepage cards, so it cannot drift from either, and
 * it links only to pages that are indexed.
 */
export const dynamic = "force-static";

interface Feature {
  label: string;
  text: string;
}

function features(items: readonly Feature[]): string {
  return items.map((f) => `- **${f.label}.** ${f.text}`).join("\n");
}

/** A summary, the implementation notes under it, and the stack. */
function technical(summary: string, card: { features: readonly Feature[]; tags: readonly string[] }): string {
  return `${summary}\n\n${features(card.features)}\n\nBuilt with: ${card.tags.join(", ")}.`;
}

function project(title: string, body: string, links: [string, string][] = []): string {
  const linkLine = links.map(([label, url]) => `[${label}](${url})`).join(" · ");
  return [`### ${title}`, body, linkLine].filter(Boolean).join("\n\n");
}

function build(): string {
  const pages = INDEXED_PAGES.map(
    (p) => `- [${p.title}](${absoluteUrl(p.path)}): ${p.description}`,
  ).join("\n");

  const projects = [
    project(
      MFRS.title,
      `${MFRS.tagline} ${MFRS.description}\n\n${features(MFRS.features)}\n\nBuilt with: ${MFRS.tags.join(", ")}.`,
      [["Game page", absoluteUrl("/river")]],
    ),
    project(
      OATHKEEP.title,
      `${OATHKEEP.tagline} ${OATHKEEP.description}

${features(OATHKEEP.features)}

Built with: ${OATHKEEP.tags.join(", ")}.`,
    ),
    project(
      "Prognosticator",
      `${technical(SUMMARIES.prognosticator, PROGNOSTICATOR_CARD)}\n\nScreens:\n\n${features(
        PROGNOSTICATOR_SCREENSHOTS.map((s) => ({ label: s.label, text: s.description })),
      )}`,
    ),
    project(
      `Prognosticator: ${VISUALIZER_SCENES.title}`,
      `${VISUALIZER_SCENES.tagline} ${VISUALIZER_SCENES.description}\n\n${features(VISUALIZER_SCENES.features)}`,
    ),
    ...SCENES.map((scene) =>
      project(`Prognosticator visualizer: ${scene.title}`, `${scene.description}

Built with: ${scene.tags.join(", ")}.`),
    ),
    project(
      TESTQ.title,
      `${TESTQ.tagline} ${TESTQ.description}\n\n${features(TESTQ.features)}\n\nBuilt with: ${TESTQ.tags.join(", ")}.`,
      [["Source", TESTQ.repoUrl]],
    ),
    project("hobbit.house", technical(SUMMARIES.hobbitHouse, HOBBIT_HOUSE), [
      ["Source", "https://github.com/BigFancyBen/hobbit-ccp"],
    ]),
    project("Scrandle", technical(SUMMARIES.scrandle, SCRANDLE), [["Build plan", absoluteUrl("/scrandle")]]),
    project("Scranbot", technical(SUMMARIES.scranbot, SCRANBOT)),
    project("Yut Hut", technical(SUMMARIES.yutHut, YUT_HUT)),
    project("MTG Commander Scorekeeper", SUMMARIES.commander, [["Open", absoluteUrl("/commander")]]),
    project("Magic Tutor Helper", SUMMARIES.tutorHelper, [["Open", absoluteUrl("/tutor-helper")]]),
    project("MTG Token Helper", SUMMARIES.tokenHelper, [["Open", absoluteUrl("/token-helper")]]),
    project("FloatWise", SUMMARIES.floatwise, [["Open", absoluteUrl("/floatwise")]]),
    project("Dota 2 Randomizer", SUMMARIES.dotaRandomizer, [["Open", absoluteUrl("/dota-randomizer")]]),
    project("IRLScape", SUMMARIES.irlscape, [
      ["Video", "https://www.youtube.com/watch?v=gCofVhR5HUQ"],
    ]),
    project("OSRS Progress Generator", SUMMARIES.osrsProgress),
  ].join("\n\n");

  return [
    `# ${SITE_NAME}`,
    `> ${SITE_DESCRIPTION}`,
    `The personal site of ${AUTHOR.name} (${AUTHOR.sameAs[0]}). The homepage is a showcase of things built outside of work. Several of them are small web apps hosted on this site, which run in the browser and keep their state in localStorage.`,
    `## Pages\n\n${pages}`,
    `## Projects\n\n${projects}`,
    "",
  ].join("\n\n");
}

export function GET() {
  return new Response(build(), {
    headers: { "Content-Type": "text/markdown; charset=utf-8" },
  });
}
