import {
  MTG_GROUP,
  PROGNOSTICATOR_SCREENSHOTS,
  SCENES,
  SECTION_COPY,
  SMALL_PROJECTS,
  type SectionId,
  type SmallProject,
} from "../homepage/projects";

/**
 * What the museum's details panel shows for each exhibit, keyed by exhibit id. Nothing is written
 * here: a project's panel is built from the entry the homepage renders its section from
 * (SECTION_COPY in homepage/projects.ts), so what the homepage drops, the panel drops too.
 */
export interface DetailLink {
  label: string;
  href: string;
}

export interface DetailFeature {
  label: string;
  text: string;
}

/** A sub-block under the project, for what the grid shows as a group (apps, scenes, slides). */
export interface DetailSection {
  heading: string;
  text: string[];
  features?: DetailFeature[];
  tags?: string[];
  links?: DetailLink[];
}

export interface ProjectDetail {
  /** The title the homepage shows. */
  title: string;
  kicker?: string;
  tagline?: string;
  description: string[];
  features: DetailFeature[];
  tags: string[];
  links: DetailLink[];
  sections: DetailSection[];
}

/** A homepage link as the panel shows it. */
const arrow = (l: DetailLink): DetailLink => ({ label: `${l.label} \u2192`, href: l.href });

/**
 * The exhibits that stand for the homepage's smaller projects: each hangs these projects' pictures
 * (museum-lite/exhibits.ts) and its panel shows their copy. Ids are SMALL_PROJECTS'.
 */
export const SMALL_EXHIBITS = {
  magic: ["commander", "tutor-helper", "token-helper"],
  floatwise: ["floatwise"],
  "dota-randomizer": ["dota-randomizer"],
  irlscape: ["irlscape", "osrs-progress"],
} as const;

function detail(d: Partial<ProjectDetail> & { title: string }): ProjectDetail {
  return { description: [], features: [], tags: [], links: [], sections: [], ...d };
}

type Copied = Exclude<SectionId, "more">;

/**
 * A homepage section as a panel. Under its title the homepage has one sentence, and for some
 * projects a paragraph after it: with both, the sentence is the panel's tagline; alone, it is the text.
 */
function fromSection(id: Copied, sections: DetailSection[] = []): ProjectDetail {
  const c = SECTION_COPY[id];
  return detail({
    title: c.title,
    kicker: c.status,
    ...(c.description ? { tagline: c.lede, description: [c.description] } : { description: [c.lede] }),
    features: [...(c.features ?? [])],
    tags: [...(c.tags ?? [])],
    links: (c.links ?? []).map(arrow),
    sections,
  });
}

/** A homepage section as a block under another exhibit's panel. */
function asSection(id: Copied): DetailSection {
  const c = SECTION_COPY[id];
  return {
    heading: c.title,
    text: [c.lede, ...(c.description ? [c.description] : [])],
    features: c.features && [...c.features],
    tags: c.tags && [...c.tags],
    links: c.links?.map(arrow),
  };
}

const small = (ids: readonly string[]): SmallProject[] => SMALL_PROJECTS.filter((p) => ids.includes(p.id));
const smallLinks = (p: SmallProject): DetailLink[] => (p.href && p.linkLabel ? [arrow({ label: p.linkLabel, href: p.href })] : []);
const smallSection = (p: SmallProject): DetailSection => ({ heading: p.title, text: [p.description], tags: p.tags.length ? p.tags : undefined, links: smallLinks(p) });

/** A smaller project's panel: the first one's own card, and any others it shares the wall with below it. */
function smallDetail(ids: readonly string[]): ProjectDetail {
  const [first, ...rest] = small(ids);
  return detail({
    title: first?.title ?? "",
    description: first ? [first.description] : [],
    tags: first?.tags ?? [],
    links: first ? smallLinks(first) : [],
    sections: rest.map(smallSection),
  });
}

export const PROJECT_DETAILS: Record<string, ProjectDetail> = {
  mfrs: fromSection("mfrs"),
  /* The homepage's gallery shows one screen's label and text at a time; the panel lists them all. */
  prognosticator: fromSection(
    "prognosticator",
    PROGNOSTICATOR_SCREENSHOTS.map((s) => ({ heading: s.label, text: [s.description] })),
  ),
  /* The homepage's scene picker shows one scene at a time; the panel lists them all. */
  warehouse: fromSection(
    "warehouse",
    SCENES.map((scene) => ({ heading: scene.title, text: [scene.description], tags: scene.tags })),
  ),
  testq: fromSection("testq"),
  /* Scrandle and its bot share an exhibit. */
  scrandle: fromSection("scrandle", [asSection("scranbot")]),
  "yut-hut": fromSection("yut-hut"),
  "hobbit-house": fromSection("hobbit-house"),
  /* The smaller projects: each card as the homepage has it. The three Magic tools share an exhibit. */
  magic: detail({ title: MTG_GROUP.title, sections: small(SMALL_EXHIBITS.magic).map(smallSection) }),
  floatwise: smallDetail(SMALL_EXHIBITS.floatwise),
  "dota-randomizer": smallDetail(SMALL_EXHIBITS["dota-randomizer"]),
  irlscape: smallDetail(SMALL_EXHIBITS.irlscape),
  oathkeep: fromSection("oathkeep"),
  /* No card on the homepage: its title, and the link the old homepage carried. */
  resume: detail({
    title: "R\u00e9sum\u00e9",
    links: [{ label: "Resume", href: "/resume" }],
  }),
};
