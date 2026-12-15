// The tools the model can call. Each one returns a slice of lib/portfolio.ts,
// and most also produce a card in the chat (see lib/tool-widgets.ts).

import { plainText } from "../glossary";
import { education, events, experience, profile, projects, publications, skills } from "../portfolio";
import { END_CONVERSATION_TOOL, type EndReason } from "../safety";
import { skillInfo } from "../skill-info";
import { searchBlog } from "./blog-search";
import { resumeText } from "./resume";
import { formatSpan, KIND_LABEL, milestones, monthsSince, parsePeriod, TIMELINE_KINDS, isTimelineKind } from "../milestones";
import { compareSlugs } from "../tool-widgets";
import { odysseyReady, proReady, qualityReady, xlReady } from "./odyssey";

type Json = Record<string, unknown>;

type ToolDef = {
  description: string;
  parameters: Json;
  label: (args: Json) => string;
  doneLabel: (args: Json) => string;
  /** `args` replaces what the model sent, e.g. a cleaned-up card */
  run: (args: Json) => { result: unknown; meta: string; args?: Json };
};

const noArgs = { type: "object", properties: {}, additionalProperties: false };
const slugs = projects.map((p) => p.slug);
const projectName = (slug: unknown) => projects.find((p) => p.slug === slug)?.name ?? "project";
const blogQuery = (a: Json) => (typeof a.query === "string" ? a.query.trim().slice(0, 200) : "");
const names = (v: unknown) => (compareSlugs(v) ?? []).map(projectName).join(" and ") || "projects";

const TOOLS: Record<string, ToolDef> = {
  get_profile: {
    description: "Aayan's bio, roles and links.",
    parameters: noArgs,
    label: () => "Reading profile",
    doneLabel: () => "Read profile",
    run: () => ({
      result: { name: profile.name, roles: profile.roles, bio: plainText(profile.bio), links: profile.links },
      meta: "1 result",
    }),
  },
  get_projects: {
    description:
      "Aayan's projects (optionally only the given slugs).",
    parameters: {
      type: "object",
      properties: { slugs: { type: "array", items: { type: "string", enum: slugs } } },
      additionalProperties: false,
    },
    label: () => "Fetching projects",
    doneLabel: () => "Fetched projects",
    run: (args) => {
      const want = Array.isArray(args.slugs) ? (args.slugs as string[]) : null;
      const list = projects
        .filter((p) => !want || want.includes(p.slug))
        .map(({ slug, name, period, summary, tags, links }) => ({ slug, name, period, summary, tags, links }));
      return { result: list, meta: `${list.length} ${list.length === 1 ? "result" : "results"}` };
    },
  },
  get_project: {
    description: "One project in detail.",
    parameters: {
      type: "object",
      properties: { slug: { type: "string", enum: slugs } },
      required: ["slug"],
      additionalProperties: false,
    },
    label: (a) => `Opening ${projectName(a.slug)}`,
    doneLabel: (a) => `Read ${projectName(a.slug)}`,
    run: (args) => {
      const p = projects.find((x) => x.slug === args.slug);
      if (!p) return { result: { error: `No project "${String(args.slug)}". Known: ${slugs.join(", ")}` }, meta: "not found" };
      const { image: _image, ...rest } = p;
      return { result: rest, meta: "1 result" };
    },
  },
  get_experience: {
    description:
      "Work experience (type says whether each role is paid, volunteer or work experience; reference names the reference he has from it), how to request his references, and events he was invited to.",
    parameters: noArgs,
    label: () => "Reading experience",
    doneLabel: () => "Read experience",
    run: () => ({
      result: {
        experience: experience.map(({ logo: _logo, ...e }) => e),
        references: {
          sentOnRequest: true,
          howToRequest: `The "Request references" button under Education & certificates in Regular mode, or email ${profile.links.email} with the subject "Reference request".`,
        },
        events,
      },
      meta: `${experience.length + events.length} entries`,
    }),
  },
  get_skills: {
    description: "Technical skills: what each one is and which of his projects use it.",
    parameters: noArgs,
    label: () => "Checking skills",
    doneLabel: () => "Checked skills",
    run: () => ({
      result: Object.fromEntries(
        Object.entries(skills).map(([group, list]) => [
          group,
          list.map((name) => {
            const info = skillInfo[name];
            const usedIn = [
              ...(info?.projects ?? []).map((slug) => projects.find((p) => p.slug === slug)?.name ?? slug),
              ...(info?.alsoIn ?? []),
            ];
            return { name, whatItIs: info?.what, usedIn };
          }),
        ]),
      ),
      meta: `${Object.values(skills).flat().length} skills`,
    }),
  },
  get_education: {
    description: "His education and certificates.",
    parameters: noArgs,
    label: () => "Reading education",
    doneLabel: () => "Read education",
    run: () => ({ result: education, meta: `${education.length} entries` }),
  },
  get_publications: {
    description: "Research papers.",
    parameters: noArgs,
    label: () => "Searching research",
    doneLabel: () => "Searched research",
    run: () => ({ result: publications, meta: `${publications.length} papers` }),
  },
  get_contact: {
    description: "Email and social links.",
    parameters: noArgs,
    label: () => "Finding contact details",
    doneLabel: () => "Found contact details",
    run: () => ({
      result: { email: profile.links.email, x: profile.links.x, linkedin: profile.links.linkedin, github: profile.links.github },
      meta: "4 links",
    }),
  },
  get_resume: {
    description: "Link to his resume PDF, shown as a download card. Use when someone wants the resume itself.",
    parameters: noArgs,
    label: () => "Fetching resume",
    doneLabel: () => "Fetched resume",
    run: () => ({ result: { resume: profile.links.resume }, meta: "1 file" }),
  },
  read_resume: {
    description:
      "The full text of his resume: what he did in each role, how his projects were built, research collaborators, skills, certificates and events. Use it for details the other tools don't cover.",
    parameters: noArgs,
    label: () => "Reading resume",
    doneLabel: () => "Read resume",
    run: () => ({ result: { resume: resumeText(), pdf: profile.links.resume }, meta: "1 page" }),
  },
  compare_projects: {
    description: "Side-by-side comparison card of 2-3 projects.",
    parameters: {
      type: "object",
      properties: { slugs: { type: "array", items: { type: "string", enum: slugs }, minItems: 2, maxItems: 3 } },
      required: ["slugs"],
      additionalProperties: false,
    },
    label: (a) => `Comparing ${names(a.slugs)}`,
    doneLabel: (a) => `Compared ${names(a.slugs)}`,
    run: (args) => {
      const want = compareSlugs(args.slugs);
      if (!want) return { result: { error: `Pick 2-3 of: ${slugs.join(", ")}` }, meta: "not shown" };
      const list = want.map((s) => {
        const { image: _image, ...p } = projects.find((x) => x.slug === s)!;
        const { start, ongoing } = parsePeriod(p.period);
        return { ...p, active_for: formatSpan(monthsSince(start)), ongoing };
      });
      return { result: list, meta: `${list.length} projects` };
    },
  },
  get_timeline: {
    description: "Timeline card of Aayan's milestones, newest first. Optionally only some kinds.",
    parameters: {
      type: "object",
      properties: { include: { type: "array", items: { type: "string", enum: TIMELINE_KINDS } } },
      additionalProperties: false,
    },
    label: () => "Building timeline",
    doneLabel: () => "Built timeline",
    run: (args) => {
      const include = Array.isArray(args.include) ? args.include.filter(isTimelineKind) : [];
      const list = milestones(include).map((m) => ({ when: m.dateLabel, kind: m.tag ?? KIND_LABEL[m.kind], title: m.title, detail: m.subtitle }));
      return { result: list, meta: `${list.length} milestones` };
    },
  },
  search_blog: {
    description:
      "Search Aayan's blog posts: how his models were made and trained (data, GPUs, specs, results, how to run them) and what's new on this site. Returns matching excerpts. An empty query lists the newest posts.",
    parameters: {
      type: "object",
      properties: { query: { type: "string", description: 'A few keywords from the question, e.g. "Athena-3 training".' } },
      required: ["query"],
      additionalProperties: false,
    },
    label: (a) => (blogQuery(a) ? `Searching the blog for "${blogQuery(a)}"` : "Browsing the blog"),
    doneLabel: (a) => (blogQuery(a) ? `Searched the blog for "${blogQuery(a)}"` : "Browsed the blog"),
    run: (args) => {
      const query = blogQuery(args);
      const { mode, posts } = searchBlog(query);
      // the card lists the posts; the model gets the passages to answer from
      const card = posts.map(({ slug, title, date, summary }) => ({ slug, title, date, summary }));
      const result = posts.length
        ? posts.map(({ title, date, url, summary, excerpts }) =>
            mode === "latest" ? { title, date, url, summary } : { title, date, url, excerpts },
          )
        : { posts: [], note: "No blog post covers this." };
      const meta = posts.length ? `${posts.length} ${posts.length === 1 ? "post" : "posts"}` : "no matches";
      return { result, meta, args: { query, posts: card } };
    },
  },
  end_conversation: {
    description: END_CONVERSATION_TOOL.function.description,
    parameters: END_CONVERSATION_TOOL.function.parameters as unknown as Json,
    label: () => "Ending conversation",
    doneLabel: () => "Ended conversation",
    run: (args) => ({
      result: { ended: true },
      meta: args.reason === "abuse" ? "abuse" : "security risk",
    }),
  },
};

/** generate_image only gets things ready (the card makes it), so app/api/chat/route.ts handles it
 *  rather than runTool. It's offered when OdysseyXL or Odyssey Pro is connected, with the options
 *  that fit what's connected. */
function generateImageSchema() {
  const xl = xlReady();
  const pro = proReady();
  const modes = [xl && "OdysseyXL (Aayan's SDXL fine-tune for photoreal images, a few seconds)", pro && "Odyssey Pro (his agentic multimodal generation system, in alpha: it plans the request, makes a 16-megapixel image or a five-second 1344×768 video with sound, then checks it against the request and fixes what's wrong)"].filter(Boolean);
  return {
    description: `Make ${pro ? "an image or a short video" : "an image"} for the visitor with Aayan's own models: ${modes.join(", or ")}.${xl && pro ? " The card lets the visitor choose between them." : ""} It returns straight away; the card makes it.`,
    parameters: {
      type: "object",
      properties: {
        prompt: {
          type: "string",
          description:
            "What to make, in English, under 60 words: the subject, setting, lighting and style. Keep everything the visitor asked for and add visual detail.",
        },
        aspect: { type: "string", enum: ["square", "portrait", "landscape"] },
        ...(pro && {
          kind: {
            type: "string",
            enum: ["image", "video", "either"],
            description: "image when they asked for a picture, video when they asked for a video, clip or animation, either when they didn't say.",
          },
        }),
        ...(xl &&
          pro && {
            mode: {
              type: "string",
              enum: qualityReady() ? ["odysseyxl", "pro", "quality"] : ["odysseyxl", "pro"],
              description: qualityReady()
                ? "Only if the visitor names a mode: odysseyxl, pro (Odyssey Pro, or its fast mode) or quality (Odyssey Pro's quality mode: a landscape video redrawn at 2K). Leave it out otherwise, so they can choose in the card."
                : "Only if the visitor names OdysseyXL or Odyssey Pro. Leave it out otherwise, so they can choose in the card.",
            },
          }),
      },
      required: ["prompt"],
      additionalProperties: false,
    },
  };
}

const schemas = Object.entries(TOOLS).map(([name, t]) => ({
  type: "function" as const,
  function: { name, description: t.description, parameters: t.parameters },
}));

/** Tool list in the OpenAI-compatible format Groq expects (checked per request, as it depends on settings). */
export const toolSchemas = () => [
  ...schemas,
  ...(odysseyReady() ? [{ type: "function" as const, function: { name: "generate_image", ...generateImageSchema() } }] : []),
];


export function runTool(name: string, args: Json) {
  const t = TOOLS[name];
  if (!t) return { label: name, doneLabel: name, result: { error: `Unknown tool ${name}` }, meta: "error", args };
  const { result, meta, args: cleaned } = t.run(args);
  return { label: t.label(args), doneLabel: t.doneLabel(args), result, meta, args: cleaned ?? args };
}

export const isEndReason = (v: unknown): v is EndReason => v === "abuse" || v === "security";

// Follow-up suggestions come from which tools ran, so they always match what was just shown.
const FOLLOW_UPS: Record<string, string[]> = {
  get_profile: ["What projects has he built?", "Where has he worked?", "What's his tech stack?"],
  get_projects: ["Tell me more about Athena", "What's his tech stack?", "Has he published any research?"],
  get_project: ["What other projects has he built?", "What's his tech stack?", "Has he published any research?"],
  get_experience: ["What projects has he built?", "Has he published any research?", "How can I contact him?"],
  get_skills: ["Which projects use Diffusers?", "Where has he worked?", "Show me his certificates"],
  get_education: ["What's his tech stack?", "What projects has he built?", "Where has he worked?"],
  get_publications: ["What is Athena?", "Where has he worked?", "How can I contact him?"],
  get_contact: ["Can I see his resume?", "What projects has he built?"],
  get_resume: ["Where has he worked?", "How can I contact him?"],
  compare_projects: ["Show me his timeline", "What's his tech stack?", "How can I contact him?"],
  get_timeline: ["Compare Athena and OdysseyXL", "Where has he worked?", "How can I contact him?"],
  search_blog: ["What else has he written?", "What projects has he built?", "How can I contact him?"],
  run_stallion: ["How was Stallion trained?", "What is Senna?", "What other projects has he built?"],
  generate_image: ["How was OdysseyXL trained?", "Compare OdysseyXL with FLUX", "What other projects has he built?"],
};

export function followUpsFor(toolNames: string[]) {
  const last = [...toolNames].reverse().find((n) => FOLLOW_UPS[n]);
  return last ? FOLLOW_UPS[last] : ["What projects has he built?", "Where has he worked?", "How can I contact him?"];
}
