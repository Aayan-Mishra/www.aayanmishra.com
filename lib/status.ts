// The status page (/status). This file is the only thing that sets what it shows.
//
// To change a status:
//   1. Change a `status` below to one of: "operational", "rolling-out", "degraded",
//      "maintenance" or "outage". Add a `note` if you want a short line under it.
//   2. Set `updated` to today's date.
//   3. Push to main. The site redeploys in about a minute.
//
// This also works from a phone: open this file on github.com, tap the pencil, edit, and commit.
//
// Why it's safe: there's no login page or edit form to attack. Only someone who can push to the
// repo can change a status. A typo (a status that isn't one of the five) fails the build, and the
// live site keeps showing the last good version.

export type Status = "operational" | "rolling-out" | "degraded" | "maintenance" | "outage";

/** The day the statuses were last checked or changed (YYYY-MM-DD). */
export const updated = "2026-12-15";

export const services: Service[] = [
  { name: "OdysseyXL", slug: "odysseyxl", status: "operational" },
  {
    name: "Odyssey Pro",
    slug: "odyssey-pro",
    parts: [
      { name: "Image", status: "operational" },
      { name: "Video", status: "operational" },
      { name: "Upscaling", status: "rolling-out", note: "Sharper 2K videos are on their way." },
    ],
  },
  { name: "Stallion", slug: "stallion", status: "operational" },
];

// ---- everything below is how the page reads the list above; no need to touch it ----

export type Part = { name: string; status: Status; note?: string };

export type Service = {
  name: string;
  /** links the name to the project's page, /projects/<slug> */
  slug?: string;
  note?: string;
} & ({ status: Status; parts?: never } | { parts: Part[]; status?: never });

export const STATUS_LABEL: Record<Status, string> = {
  operational: "Operational",
  "rolling-out": "Rolling Out",
  degraded: "Degraded",
  maintenance: "Maintenance",
  outage: "Outage",
};

// worst first: the top line goes by the worst status on the page
const SEVERITY: Status[] = ["outage", "degraded", "maintenance", "rolling-out", "operational"];

export function worst(statuses: Status[]): Status {
  return SEVERITY.find((s) => statuses.includes(s)) ?? "operational";
}

/** Every status on the page, parts included. */
export function allStatuses(): Status[] {
  return services.flatMap((s) => (s.parts ? s.parts.map((p) => p.status) : [s.status]));
}

const HEADLINE: Record<Status, string> = {
  operational: "All systems operational",
  "rolling-out": "All systems operational", // something new on its way isn't a problem
  degraded: "Something is running slowly",
  maintenance: "Something is under maintenance",
  outage: "Something is down",
};

/** The line at the top of the page, e.g. "All systems operational", and what's rolling out. */
export function summary() {
  const overall = worst(allStatuses());
  const rollingOut = services.flatMap((s) =>
    s.parts
      ? s.parts.filter((p) => p.status === "rolling-out").map((p) => `${s.name} ${p.name}`)
      : s.status === "rolling-out"
        ? [s.name]
        : [],
  );
  return { overall, headline: HEADLINE[overall], rollingOut };
}
