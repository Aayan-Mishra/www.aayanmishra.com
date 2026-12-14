// Each project's own address (/projects/athena): the home page with that project's popup open, so a
// shared link goes straight to its video. The link preview is the video's poster, or the card picture for a
// project without a video. Only projects with
// a popup get an address; any other /projects/... address is a 404.

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { profile, projects } from "@/lib/portfolio";
import { projectDetails } from "@/lib/project-details";

type Props = { params: Promise<{ slug: string }> };

export const dynamicParams = false;

const withPopup = () => projects.filter((p) => projectDetails[p.slug]);

export function generateStaticParams() {
  return withPopup().map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const p = withPopup().find((x) => x.slug === slug);
  if (!p) return {};
  const title = `${p.name} — ${profile.name}`;
  const description = p.summary;
  const poster = projectDetails[slug].video?.poster;
  const images = poster
    ? [{ url: poster, width: 1920, height: 1080, alt: `${p.name}'s launch video` }]
    : [{ url: p.image, alt: p.name }];
  return {
    title,
    description,
    alternates: { canonical: `/projects/${slug}` },
    openGraph: { type: "website", url: `/projects/${slug}`, siteName: profile.name, title, description, ...(images && { images }) },
    twitter: { card: "summary_large_image", title, description, creator: `@${profile.handle}`, ...(images && { images }) },
  };
}

export default async function ProjectPage({ params }: Props) {
  const { slug } = await params;
  if (!withPopup().some((p) => p.slug === slug)) notFound();
  return <AppShell initialProject={slug} />;
}
