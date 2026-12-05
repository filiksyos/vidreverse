import { isInstagramMediaUrl, parseInstagramReel } from "./instagram-reel";

export const videoNoStore = { "Cache-Control": "no-store" };

export class VideoRequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export function videoErrorResponse(error: unknown, fallback: string) {
  const known = error instanceof VideoRequestError;
  const status = known ? error.status : 502;
  const reason = known ? error.message : error instanceof Error ? error.name : "unknown";
  if (status >= 500) console.warn("[vidreverse] request failed", { status, reason });
  else if (status !== 400) console.info("[vidreverse] request declined", { status, reason });
  return Response.json({ error: known ? error.message : fallback }, {
    status,
    headers: videoNoStore,
  });
}

export async function readReelShortcode(request: Request) {
  const input = await request.json().catch(() => null);
  const shortcode = typeof input?.url === "string" ? parseInstagramReel(input.url) : null;
  if (!shortcode) throw new VideoRequestError("Paste a public Instagram Reel or video link.", 400);
  return shortcode;
}

type InstagramPost = {
  type?: string;
  link?: unknown;
  video_versions?: { url?: unknown }[];
  carousel_items?: InstagramPost[];
};

function candidateUrls(post: InstagramPost | undefined) {
  const posts = post?.type === "carousel" && Array.isArray(post.carousel_items) ? post.carousel_items : [post];
  const urls = posts.flatMap((item) => {
    if (!item) return [];
    const versions = Array.isArray(item.video_versions) ? item.video_versions.map((version) => version?.url) : [];
    return ["reel", "video"].includes(item.type ?? "") ? [item.link, ...versions] : versions;
  });
  return [...new Set(urls.filter((url): url is string => typeof url === "string" && url.length > 0))];
}

async function fetchMedia(url: string, signal: AbortSignal): Promise<Response | null> {
  for (let redirects = 0; redirects <= 2; redirects++) {
    if (!isInstagramMediaUrl(url)) return null;
    const response = await fetch(url, {
      headers: { "Accept-Encoding": "identity" },
      cache: "no-store",
      redirect: "manual",
      signal,
    });
    const type = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
    if (response.status === 200 && response.body &&
      (type === "video/mp4" || (type === "application/octet-stream" && /\.mp4$/i.test(new URL(url).pathname)))) {
      return response;
    }
    const location = response.headers.get("location");
    await response.body?.cancel();
    if (!location || ![301, 302, 303, 307, 308].includes(response.status)) {
      console.warn("[instagram-video] CDN returned", response.status, type ?? "no content type");
      return null;
    }
    url = new URL(location, url).href;
  }
  return null;
}

async function publicEmbedCandidates(shortcode: string, kind: "p" | "reel", signal: AbortSignal) {
  const url = new URL(`/${kind}/${shortcode}/embed/`, "https://www.instagram.com");
  try {
    const response = await fetch(url, {
      headers: { Accept: "text/html" },
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]),
    });
    if (!response.ok || !response.headers.get("content-type")?.includes("text/html")) {
      await response.body?.cancel();
      return { urls: [], unavailable: response.status === 429 || response.status >= 500 };
    }
    const html = await response.text();
    // Instagram serializes its public embed data as JSON inside a script string.
    const decoded = html.replace(/\\+"/g, '"').replace(/\\+\//g, "/");
    const candidates = [...decoded.matchAll(/"video_url"\s*:\s*"([^"<>\s]+)"/g)];
    const urls = candidates.map((match) => {
      try {
        return JSON.parse(`"${match[1]}"`) as string;
      } catch {
        return "";
      }
    });
    return { urls, unavailable: false };
  } catch (error) {
    console.warn("[instagram-video] Public embed failed", error instanceof Error ? error.name : "unknown");
    return { urls: [], unavailable: true };
  }
}

async function searchApiCandidates(shortcode: string, key: string, signal: AbortSignal) {
  const lookup = new URL("https://www.searchapi.io/api/v1/search");
  lookup.searchParams.set("engine", "instagram_post");
  lookup.searchParams.set("post_id", shortcode);
  try {
    const response = await fetch(lookup, {
      headers: { Authorization: `Bearer ${key}` },
      cache: "no-store",
      signal: AbortSignal.any([signal, AbortSignal.timeout(18_000)]),
    });
    if (!response.ok) {
      console.warn("[instagram-video] SearchAPI returned", response.status);
      await response.body?.cancel();
      return [];
    }
    const { post } = await response.json() as { post?: InstagramPost };
    return candidateUrls(post);
  } catch (error) {
    console.warn("[instagram-video] SearchAPI request failed", error instanceof Error ? error.name : "unknown");
    return [];
  }
}

export async function openInstagramVideo(shortcode: string, requestSignal: AbortSignal) {
  const key = process.env.SEARCHAPI_API_KEY?.trim();
  const embed = await publicEmbedCandidates(shortcode, "p", requestSignal);
  const candidates = new Set(embed.urls.filter(isInstagramMediaUrl));

  async function tryCandidates(urls: string[]) {
    const cdnSignal = AbortSignal.any([requestSignal, AbortSignal.timeout(35_000)]);
    for (const url of urls.slice(0, 4)) {
      if (cdnSignal.aborted) break;
      const attempt = new AbortController();
      const timer = setTimeout(() => attempt.abort(), 7000);
      try {
        const video = await fetchMedia(url, AbortSignal.any([attempt.signal, cdnSignal]));
        if (video) return video;
      } catch (error) {
        console.warn("[instagram-video] CDN request failed", error instanceof Error ? error.name : "unknown");
      } finally {
        clearTimeout(timer);
      }
    }
    return null;
  }

  const publicVideo = await tryCandidates([...candidates]);
  if (publicVideo) return publicVideo;
  requestSignal.throwIfAborted();
  const reel = await publicEmbedCandidates(shortcode, "reel", requestSignal);
  const reelUrls = reel.urls.filter((url) => isInstagramMediaUrl(url) && !candidates.has(url));
  const reelVideo = await tryCandidates(reelUrls);
  if (reelVideo) return reelVideo;
  reelUrls.forEach((url) => candidates.add(url));
  if (key) {
    const alternatives = (await searchApiCandidates(shortcode, key, requestSignal))
      .filter((url) => isInstagramMediaUrl(url) && !candidates.has(url));
    const alternateVideo = await tryCandidates(alternatives);
    if (alternateVideo) return alternateVideo;
    alternatives.forEach((url) => candidates.add(url));
  }
  requestSignal.throwIfAborted();
  if (candidates.size) {
    throw new VideoRequestError("Instagram’s video server could not deliver this clip. Try again or paste a different link.", 502);
  }
  if (embed.unavailable && reel.unavailable) {
    throw new VideoRequestError("Instagram is temporarily unavailable. Try again shortly.", 503);
  }
  throw new VideoRequestError("Instagram didn’t provide a playable video. Check that it’s public or try a different Reel.", 422);
}
