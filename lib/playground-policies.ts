// What people accept before using Odyssey Playground or Pantheon Playground: the Privacy Policy, the Terms of Service and the
// Testing Policy (content/legal/). AGREEMENT is the version they accept, recorded in the database
// (supabase/migrations/…_playground_agreements.sql). Change it to the day you change any of them in a way
// people should accept again, and everyone is asked again the next time they open the Playground.

export const AGREEMENT = "2026-12-23";

/** What the tick boxes are for, in the order they're shown: each one's form field and its page. */
export const POLICIES = [
  { field: "privacy", label: "Privacy Policy", href: "/privacy" },
  { field: "terms", label: "Terms of Service", href: "/terms" },
  { field: "testing", label: "Testing Policy", href: "/testing-policy" },
] as const;
