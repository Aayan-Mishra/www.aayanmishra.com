// /testing-policy: Odyssey Playground's Testing Policy, the extra rules for its beta. People accept it, with
// the Terms and the Privacy Policy, before they use the Playground (components/playground/agree.tsx). The
// text is content/legal/testing-policy.md: edit that file to change it.

import type { Metadata } from "next";
import { LegalPage } from "@/components/legal-page";
import { getLegal } from "@/lib/legal";
import { profile } from "@/lib/portfolio";

const doc = getLegal("testing-policy");
const title = `Testing Policy — ${profile.name}`;

export const metadata: Metadata = {
  title,
  description: doc.summary,
  alternates: { canonical: "/testing-policy" },
  openGraph: { type: "website", url: "/testing-policy", siteName: profile.name, title, description: doc.summary },
};

export default function Page() {
  return <LegalPage name="testing-policy" label="Testing Policy" />;
}
