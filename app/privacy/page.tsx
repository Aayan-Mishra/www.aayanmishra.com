// /privacy: the Privacy Policy. The text is content/legal/privacy.md: edit that file to change it.

import type { Metadata } from "next";
import { LegalPage } from "@/components/legal-page";
import { getLegal } from "@/lib/legal";
import { profile } from "@/lib/portfolio";

const doc = getLegal("privacy");
const title = `Privacy Policy — ${profile.name}`;

export const metadata: Metadata = {
  title,
  description: doc.summary,
  alternates: { canonical: "/privacy" },
  openGraph: { type: "website", url: "/privacy", siteName: profile.name, title, description: doc.summary },
};

export default function Page() {
  return <LegalPage name="privacy" label="Privacy" />;
}
