// /terms: the Terms of Service. The text is content/legal/terms.md: edit that file to change it.

import type { Metadata } from "next";
import { LegalPage } from "@/components/legal-page";
import { getLegal } from "@/lib/legal";
import { profile } from "@/lib/portfolio";

const doc = getLegal("terms");
const title = `Terms of Service — ${profile.name}`;

export const metadata: Metadata = {
  title,
  description: doc.summary,
  alternates: { canonical: "/terms" },
  openGraph: { type: "website", url: "/terms", siteName: profile.name, title, description: doc.summary },
};

export default function Page() {
  return <LegalPage name="terms" label="Terms" />;
}
