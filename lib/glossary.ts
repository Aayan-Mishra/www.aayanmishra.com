// Terms that open a preview card when linked in text with [[id|label]].
// Definitions are written for visitors, not experts.
// Each skill gets a card too (id "skill-…", built from lib/skill-info.ts), opened from its chip.

import { projects, skills } from "./portfolio";
import { skillInfo, skillTermId } from "./skill-info";

export type GlossaryArt = "machine-learning" | "transformers" | "diffusion" | "mclaren" | "super-hornet" | "sydney";

export type GlossaryEntry = {
  /** small label above the title */
  eyebrow: string;
  title: string;
  body: string;
  facts?: { label: string; value: string }[];
  href: string;
  linkLabel: string;
  /** the illustration; skill cards show the skill's logo instead */
  art?: GlossaryArt;
  /** brand colour for the link underline and accents */
  accent?: string;
  /** photographers to credit, as their licences ask (each links to the photo's page) */
  credits?: { name: string; license: string; href: string }[];
  skill?: {
    name: string;
    /** projects of his that use it, linked to the project's first link */
    projects: { name: string; href: string; image: string }[];
    alsoIn: string[];
    uses: string;
  };
};

export const glossary: Record<string, GlossaryEntry> = {
  "machine-learning": {
    eyebrow: "Concept",
    title: "Machine learning",
    body:
      "A branch of AI where computers learn patterns from data instead of following hand-written rules. Show a model enough examples and it learns to make good predictions about things it has never seen.",
    href: "https://en.wikipedia.org/wiki/Machine_learning",
    linkLabel: "Read more on Wikipedia",
    art: "machine-learning",
  },
  transformers: {
    eyebrow: "Concept",
    title: "Transformers",
    body:
      "A neural network design that reads a whole sequence at once and uses attention to work out which words matter to each other. Introduced in 2017, it's the architecture behind today's large language models.",
    href: "https://en.wikipedia.org/wiki/Transformer_(deep_learning_architecture)",
    linkLabel: "Read more on Wikipedia",
    art: "transformers",
  },
  diffusion: {
    eyebrow: "Concept",
    title: "Diffusion models",
    body:
      "A way to generate images by learning to remove noise. The model starts from pure static and cleans it up step by step until a picture that matches the prompt appears. It's how tools like Stable Diffusion work.",
    href: "https://en.wikipedia.org/wiki/Diffusion_model",
    linkLabel: "Read more on Wikipedia",
    art: "diffusion",
  },
  "formula-one": {
    eyebrow: "Formula One · My team",
    title: "McLaren Formula 1 Team",
    body:
      "Founded by New Zealand racer Bruce McLaren in 1963 and one of the most successful teams in F1 history. Known for its papaya orange cars, and Constructors' Champions in 2024 and 2025.",
    facts: [
      { label: "Base", value: "Woking, UK" },
      { label: "Drivers", value: "Norris · Piastri" },
    ],
    href: "https://www.mclaren.com/racing/",
    linkLabel: "mclaren.com/racing",
    art: "mclaren",
    accent: "#FF8000",
  },
  "super-hornet": {
    eyebrow: "Aviation · My favourite plane",
    title: "Boeing F/A-18E/F Super Hornet",
    body:
      "A twin-engine fighter built to launch from and land on aircraft carriers. It flies with the US Navy and, closer to home, the Royal Australian Air Force, and it was the star jet of Top Gun: Maverick.",
    facts: [
      { label: "First flight", value: "1995" },
      { label: "Top speed", value: "Mach 1.8" },
    ],
    href: "https://en.wikipedia.org/wiki/Boeing_F/A-18E/F_Super_Hornet",
    linkLabel: "Read more on Wikipedia",
    art: "super-hornet",
    accent: "#6F8FB3",
  },
  sydney: {
    eyebrow: "Home · Where I'm based",
    title: "Sydney, Australia",
    body:
      "The capital of New South Wales, built around one of the world's great natural harbours. Home to the Opera House, the Harbour Bridge and Barangaroo, an old container wharf that's now waterfront parkland and some of the city's tallest towers.",
    facts: [
      { label: "Opera House", value: "Opened 1973" },
      { label: "Harbour Bridge", value: "Opened 1932" },
    ],
    href: "https://en.wikipedia.org/wiki/Sydney",
    linkLabel: "Read more on Wikipedia",
    art: "sydney",
    accent: "#4A90C8",
    credits: [
      { name: "Nikpantera", license: "CC BY 4.0", href: "https://commons.wikimedia.org/wiki/File:Barangaroo_and_Darling_Harbour_night_view.png" },
      { name: "Benh Lieu Song", license: "CC BY-SA 4.0", href: "https://commons.wikimedia.org/wiki/File:Sydney_Opera_House_and_Harbour_Bridge_Dusk_(3)_2019-06-21.jpg" },
    ],
  },
};

const skillEntries: Record<string, GlossaryEntry> = Object.fromEntries(
  Object.entries(skills).flatMap(([group, list]) =>
    list.flatMap((name) => {
      const info = skillInfo[name];
      if (!info) return [];
      const used = info.projects.flatMap((slug) => {
        const p = projects.find((x) => x.slug === slug);
        return p ? [{ name: p.name, href: p.links[0]?.href ?? "", image: p.image }] : [];
      });
      const entry: GlossaryEntry = {
        eyebrow: `Skill · ${group}`,
        title: name,
        body: info.what,
        href: info.href,
        linkLabel: info.linkLabel,
        skill: { name, projects: used, alsoIn: info.alsoIn ?? [], uses: info.uses },
      };
      return [[skillTermId(name), entry]];
    }),
  ),
);
Object.assign(glossary, skillEntries);

const TERM = /\[\[([a-z0-9-]+)\|([^\]]+)\]\]/g;

export type RichSegment = { type: "text"; text: string } | { type: "term"; id: string; label: string };

/** Splits "text [[id|label]] text" into plain and term segments. */
export function parseRich(text: string): RichSegment[] {
  const out: RichSegment[] = [];
  let last = 0;
  for (const m of text.matchAll(TERM)) {
    if (m.index > last) out.push({ type: "text", text: text.slice(last, m.index) });
    out.push({ type: "term", id: m[1], label: m[2] });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ type: "text", text: text.slice(last) });
  return out;
}

/** The same text with the term markup removed (for the AI, metadata, copy). */
export const plainText = (text: string) => text.replace(TERM, "$2");
