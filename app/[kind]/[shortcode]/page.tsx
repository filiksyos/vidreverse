import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { VideoReversePage } from "@/components/video-reverse-page";
import { parseInstagramVideoPath } from "@/lib/instagram-reel";

import { facebookReelId, facebookReelUrl } from "@/lib/reel-source";

export const metadata: Metadata = {
  robots: { index: false, follow: true },
};

export default async function ReelPage({
  params,
}: {
  params: Promise<{ kind: string; shortcode: string }>;
}) {
  const { kind, shortcode } = await params;
  const path = `/${kind}/${shortcode}`;
  const facebookId = facebookReelId(path);
  if (facebookId) return <VideoReversePage initialUrl={facebookReelUrl(facebookId)} />;

  const video = parseInstagramVideoPath(path);
  if (!video) notFound();

  return <VideoReversePage initialUrl={`https://www.instagram.com/${video.kind}/${video.shortcode}/`} />;
}
