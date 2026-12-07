import { parseInstagramReel } from "./instagram-reel";

const facebookHosts = ["facebook.com", "www.facebook.com", "m.facebook.com", "web.facebook.com"];

export const reelLinkHelp = "Paste a public Instagram video or Facebook Reel link.";

export function facebookReelId(path: string) {
  return /^\/reels?\/([0-9]{5,23})\/?$/.exec(path)?.[1] ?? null;
}

export function facebookReelUrl(id: string) {
  return `https://www.facebook.com/reel/${id}/`;
}

export function parseReelSource(input: string) {
  const instagramId = parseInstagramReel(input);
  if (instagramId) return { platform: "instagram", id: instagramId, cacheKey: instagramId } as const;

  try {
    const url = new URL(input.trim());
    if (url.protocol !== "https:" || url.username || url.password || url.port || !facebookHosts.includes(url.hostname)) return null;
    const id = facebookReelId(url.pathname);
    if (id) return { platform: "facebook", id, cacheKey: `facebook-${id}` } as const;
  } catch {
    // Invalid URLs are handled by the same validation message as unsupported links.
  }
  return null;
}
