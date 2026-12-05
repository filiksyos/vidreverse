import { openInstagramVideo, readReelShortcode, videoErrorResponse, videoNoStore, VideoRequestError } from "@/lib/instagram-video";
import { videoCache } from "@/lib/video-cache";
import { promptWithReferences, referenceFrames } from "@/lib/reference-frames";
import { rankVideoFrames, reverseVideo } from "@/lib/video-reverse";

export const runtime = "nodejs";
export const preferredRegion = "iad1";
export const maxDuration = 180;

export async function POST(request: Request) {
  let claim: { shortcode: string; lease: string } | undefined;
  try {
    const shortcode = await readReelShortcode(request);
    const cache = await videoCache(shortcode).catch(() => {
      throw new VideoRequestError("VidReverse is temporarily unavailable. Try again shortly.", 503);
    });
    if (cache.state === "hit") {
      const references = await (async () => {
        const saved = await referenceFrames(shortcode);
        if (saved.length) return saved;
        const signal = AbortSignal.any([request.signal, AbortSignal.timeout(50_000)]);
        const video = await openInstagramVideo(shortcode, signal);
        const frames = await rankVideoFrames(video, signal);
        return referenceFrames(shortcode, frames);
      })().catch(() => referenceFrames(shortcode, undefined, 2).catch(() => []));
      return Response.json({ prompt: promptWithReferences(cache.prompt, references), promptText: cache.prompt, references }, {
        headers: { ...videoNoStore, "X-VidReverse-Cache": "HIT" },
      });
    }
    if (cache.state === "pending") {
      return Response.json({ status: "processing" }, { status: 202, headers: { ...videoNoStore, "Retry-After": "3" } });
    }
    if (cache.state !== "claimed") throw new Error("Unexpected cache state");

    claim = { shortcode, lease: cache.lease };
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(165_000)]);
    const video = await openInstagramVideo(shortcode, signal);
    const { prompt, frames } = await reverseVideo(video, signal);
    const references = await referenceFrames(shortcode, frames).catch(() => {
      console.warn("[vidreverse] reference frames could not be saved");
      return [];
    });
    try {
      await videoCache(shortcode, { p_lease: cache.lease, p_prompt: prompt });
    } catch {
      console.warn("[vidreverse] prompt generated but cache write failed");
      await videoCache(shortcode, { p_lease: cache.lease }).catch(() => {});
    }
    claim = undefined;
    return Response.json({ prompt: promptWithReferences(prompt, references), promptText: prompt, references }, {
      headers: { ...videoNoStore, "X-VidReverse-Cache": "MISS" },
    });
  } catch (error) {
    if (claim) await videoCache(claim.shortcode, { p_lease: claim.lease }).catch(() => {});
    const failure = error instanceof Error && error.name === "TimeoutError"
      ? new VideoRequestError("This video took too long to process. Try again or use a shorter clip.", 504)
      : error;
    return videoErrorResponse(failure, "VidReverse could not process this video. Try again shortly.");
  }
}
