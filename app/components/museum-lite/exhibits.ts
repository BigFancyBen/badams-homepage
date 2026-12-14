import {
  MFRS,
  OATHKEEP,
  PROGNOSTICATOR_SCREENSHOTS,
  PROJECT_ORDER,
  RADIANCE_SCREENSHOTS,
  SCENES,
  SCRANBOT_SHOTS,
  SCRANDLE_SHOTS,
  SMALL_PROJECTS,
  TESTQ,
  YUT_SHOTS,
} from "../homepage/projects";
import { PROJECT_DETAILS, SMALL_EXHIBITS } from "../museum/projectDetails";

/**
 * The museum's exhibits, derived from the homepage's content (homepage/projects.ts): nothing about
 * a project is written here. An exhibit takes its place in the hall from where its section is on
 * the homepage, its pictures and its loop from that section's gallery, and its title from the
 * details panel's entry (museum/projectDetails.ts, itself built from the same objects). So a
 * project that is renamed, reordered or given new pictures on the homepage changes in the museum
 * with it, with nothing to re-run: the pictures are read from /public as they are, their sizes on
 * the server (exhibitSizes.ts), and each plaque is drawn from its title in the browser (plaque.ts).
 */

/** How many pictures an exhibit hangs: the lead one large, the others below it. */
const PER_EXHIBIT = 3;

export interface LiteExhibit {
  id: string;
  title: string;
  /** Where "open this project" goes: the panel's first link, or the project's section on the homepage. */
  href: string;
  /** Files under /public. The first is the lead picture. */
  images: string[];
  /** A loop to play in the lead picture's frame, or "". */
  video: string;
}

/** A picture with its pixel size, which the wall plan needs before anything loads (see exhibitSizes.ts). */
export interface SizedExhibit extends Omit<LiteExhibit, "images"> {
  images: { src: string; w: number; h: number }[];
}

interface Picture {
  src: string;
  video?: string | null;
}

interface Source {
  /** The exhibit's id: its entry in PROJECT_DETAILS. */
  id: string;
  /** The homepage section it stands for (an id in PROJECT_ORDER), or null for one that has none. */
  section: (typeof PROJECT_ORDER)[number] | null;
  pictures: readonly Picture[];
}

/** The smaller projects' pictures, in the homepage's order. */
const small = (ids: readonly string[]): Picture[] =>
  SMALL_PROJECTS.filter((p) => ids.includes(p.id)).map((p) => ({
    src: p.image.src,
  }));

const SOURCES: Source[] = [
  { id: "mfrs", section: "mfrs", pictures: MFRS.shots },
  {
    id: "prognosticator",
    section: "prognosticator",
    pictures: PROGNOSTICATOR_SCREENSHOTS,
  },
  /* the homepage's scenes section: each scene's first shot, and the first scene's loop */
  { id: "warehouse", section: "warehouse", pictures: SCENES.map((scene) => scene.shots[0]) },
  { id: "testq", section: "testq", pictures: [TESTQ.image] },
  /* Scrandle and its bot share an exhibit, as they share a panel */
  {
    id: "scrandle",
    section: "scrandle",
    pictures: [...SCRANDLE_SHOTS.slice(0, 2), ...SCRANBOT_SHOTS],
  },
  { id: "yut-hut", section: "yut-hut", pictures: YUT_SHOTS },
  {
    id: "hobbit-house",
    section: "hobbit-house",
    pictures: RADIANCE_SCREENSHOTS,
  },
  {
    id: "magic",
    section: "more",
    pictures: small(SMALL_EXHIBITS.magic),
  },
  {
    id: "floatwise",
    section: "more",
    pictures: small(SMALL_EXHIBITS.floatwise),
  },
  {
    id: "dota-randomizer",
    section: "more",
    pictures: small(SMALL_EXHIBITS["dota-randomizer"]),
  },
  {
    id: "irlscape",
    section: "more",
    pictures: small(SMALL_EXHIBITS.irlscape),
  },
  {
    id: "oathkeep",
    section: "oathkeep",
    pictures: [...OATHKEEP.fights.slice(0, 1), ...OATHKEEP.screens],
  },
  /* not a project on the homepage: the hall's last frame */
  {
    id: "resume",
    section: null,
    pictures: [{ src: "/resume/museum-technologies.webp" }],
  },
];

/** Where an exhibit stands: its section's place on the homepage, then its first picture's place among the smaller projects. */
function place(s: Source): [number, number] {
  const section =
    s.section === null
      ? PROJECT_ORDER.length
      : PROJECT_ORDER.indexOf(s.section);
  const within = SMALL_PROJECTS.findIndex(
    (p) => p.image.src === s.pictures[0]?.src,
  );
  return [section, within];
}

export const LITE_EXHIBITS: LiteExhibit[] = SOURCES.map((s, i) => ({
  s,
  i,
  at: place(s),
}))
  .sort((a, b) => a.at[0] - b.at[0] || a.at[1] - b.at[1] || a.i - b.i)
  .map(({ s }) => {
    const detail = PROJECT_DETAILS[s.id];
    const link =
      detail?.links[0] ?? detail?.sections.flatMap((x) => x.links ?? [])[0];
    return {
      id: s.id,
      title: detail?.title ?? s.id,
      href: link?.href ?? `/#${s.section ?? s.id}`,
      images: s.pictures.slice(0, PER_EXHIBIT).map((p) => p.src),
      video: s.pictures[0]?.video ?? "",
    };
  });
