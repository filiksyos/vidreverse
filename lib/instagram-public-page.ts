import { isInstagramMediaUrl } from "./instagram-reel";

type JsonRecord = Record<string, unknown>;

function record(value: unknown): JsonRecord | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as JsonRecord
    : undefined;
}

function mediaUrls(media: JsonRecord): string[] {
  const versions = Array.isArray(media.video_versions) ? media.video_versions : [];
  const urls = [media.video_url, ...versions.map((version) => record(version)?.url)];
  return urls.filter((url): url is string => typeof url === "string" && isInstagramMediaUrl(url));
}

export function publicPostVideoUrls(html: string, shortcode: string) {
  const urls = new Set<string>();
  for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    const [, attributes, body] = match;
    if (!/\btype\s*=\s*["']application\/json["']/i.test(attributes) || !body.includes('"xig_polaris_media"')) {
      continue;
    }
    let root: unknown;
    try {
      root = JSON.parse(body);
    } catch {
      continue;
    }

    const queue: unknown[] = [root];
    for (let index = 0; index < queue.length; index++) {
      const value = queue[index];
      const node = record(value);
      if (node) {
        const result = record(node.xig_polaris_media);
        const media = record(result?.if_not_gated_logged_out);
        // Only use the requested post's video data that Instagram exposes to logged-out readers.
        if (media && (result?.code ?? media.code) === shortcode) {
          for (const url of mediaUrls(media)) urls.add(url);
          if (Array.isArray(media.carousel_media)) {
            for (const item of media.carousel_media) {
              const carouselMedia = record(item);
              if (carouselMedia) {
                for (const url of mediaUrls(carouselMedia)) urls.add(url);
              }
            }
          }
        }
      }
      for (const child of Array.isArray(value) ? value : Object.values(node ?? {})) {
        if (child && typeof child === "object") queue.push(child);
      }
    }
  }
  return [...urls];
}
