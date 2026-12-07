import { fetchMetaVideo, VideoRequestError } from "./instagram-video";
import { facebookReelUrl } from "./reel-source";
import { maxSourceBytes, videoTooLarge } from "./video-input";

export function facebookVideoCandidates(html: string) {
  const candidates = [...html.matchAll(/"(browser_native_sd_url|browser_native_hd_url|playable_url(?:_quality_hd)?|progressive_url|sd_src(?:_no_ratelimit)?|hd_src(?:_no_ratelimit)?)"\s*:\s*("(?:\\.|[^"\\])*")/g)];
  // Favor standard definition so a large HD copy cannot crowd out a usable rendition.
  const priority = (field: string) => /(?:_sd_|^sd_src)/.test(field) ? 0 : /(?:_hd_|^hd_src|_hd$)/.test(field) ? 2 : 1;
  candidates.sort((a, b) => priority(a[1]) - priority(b[1]));
  return [...new Set(candidates.map((match) => {
    try {
      return JSON.parse(match[2]) as string;
    } catch {
      return "";
    }
  }).filter(Boolean))];
}

export async function openFacebookVideo(id: string, signal: AbortSignal) {
  const attempted = new Set<string>();
  let receivedPage = false;
  let oversized = false;
  const lookupSignal = AbortSignal.any([signal, AbortSignal.timeout(35_000)]);
  const reel = facebookReelUrl(id);
  const embed = new URL("https://www.facebook.com/plugins/video.php");
  embed.searchParams.set("href", reel);
  const sources = [
    reel.slice(0, -1),
    `https://www.facebook.com/video.php?v=${id}`,
    `https://www.facebook.com/watch/?v=${id}`,
    embed.href,
  ];

  for (const url of sources) {
    if (lookupSignal.aborted) break;
    try {
      const page = await fetch(url, {
        headers: { Accept: "text/html", "Accept-Language": "en-US,en;q=0.9", "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36" },
        cache: "no-store",
        redirect: "manual",
        signal: AbortSignal.any([lookupSignal, AbortSignal.timeout(10_000)]),
      });
      if (!page.ok || !page.headers.get("content-type")?.includes("text/html")) {
        await page.body?.cancel();
        console.info("[facebook-video] Public lookup returned", page.status);
        continue;
      }
      const candidates = facebookVideoCandidates(await page.text());
      receivedPage = true;
      for (const candidate of candidates.slice(0, 6)) {
        if (lookupSignal.aborted) break;
        if (attempted.has(candidate)) continue;
        attempted.add(candidate);
        const video = await fetchMetaVideo(candidate, AbortSignal.any([lookupSignal, AbortSignal.timeout(7_000)])).catch(() => null);
        if (!video) continue;
        if (Number(video.headers.get("content-length")) <= maxSourceBytes) return video;
        oversized = true;
        await video.body?.cancel();
      }
    } catch (error) {
      console.warn("[facebook-video] Public lookup failed", error instanceof Error ? error.name : "unknown");
    }
  }
  signal.throwIfAborted();
  if (oversized) throw videoTooLarge();
  if (!receivedPage && lookupSignal.aborted) throw new VideoRequestError("Facebook took too long to respond. Try again shortly.", 503);
  throw new VideoRequestError("Facebook didn’t provide a playable video. Check that it’s public or try a different Reel.", 422);
}
