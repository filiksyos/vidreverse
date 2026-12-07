import { cleanCachedScript } from "@/lib/speech-text";
import { openInstagramVideo, videoErrorResponse, videoNoStore, VideoRequestError } from "@/lib/instagram-video";
import { openFacebookVideo } from "@/lib/facebook-video";
import { parseReelSource, reelLinkHelp } from "@/lib/reel-source";
import { videoCache } from "@/lib/video-cache";
import { promptWithReferences, referenceFrames, type ReferenceFrame } from "@/lib/reference-frames";
import { rankVideoFrames, reverseVideo } from "@/lib/video-reverse";

export const runtime = "nodejs";
export const preferredRegion = "iad1";
export const maxDuration = 180;

const buildDirections = [
  "## Production directions",
  "1. Search GitHub for the hardest visual technique in this brief and for tools that generate that effect. Inspect a working example, maintenance, documentation, timing controls and license. Among suitable options, prefer established repositories with thousands of stars. Check current counts when you can access GitHub. Reuse the best-fitting renderer, component or generator and write custom code for the remaining scene-specific work. For HTML motion consider [HyperFrames](https://github.com/heygen-com/hyperframes), for React timelines [Remotion](https://github.com/remotion-dev/remotion), and for spatial scenes [Three.js](https://github.com/mrdoob/three.js). If search is unavailable, use documented tools already available and disclose that limitation.",
  "2. Create the requested video using available assets, local tools, and services already connected and authorized for this project. Keep recurring subjects consistent. Time each visible action, label and sound cue to its beat. Where the source has speech, use the supplied script and carry its voice track across cuts. Use a local voice or available licensed footage when an external provider is unavailable.",
  "3. After showing the result, offer an upgrade only for a specific remaining weakness. For spoken delivery, ask whether the user wants to connect [ElevenLabs](https://elevenlabs.io/app/settings/api-keys) for a closer delivery using an authorized voice. For a shot that needs photorealistic imagery or motion, offer [Higgsfield](https://console.higgsfield.ai) and name the shot it would improve. Use the project’s secure connector or secret settings for credentials. Keep keys out of chat, prompts and source control. Regenerate the affected assets after the user opts in.",
].join("\n\n");

function promptResult(analysis: string, references: ReferenceFrame[]) {
  const promptText = [analysis, buildDirections].join("\n\n");
  return { promptText, prompt: promptWithReferences(promptText, references), references };
}

export async function POST(request: Request) {
  let claim: { shortcode: string; lease: string } | undefined;
  try {
    const input = await request.json().catch(() => null);
    const source = typeof input?.url === "string" ? parseReelSource(input.url) : null;
    if (!source) throw new VideoRequestError(reelLinkHelp, 400);
    const shortcode = source.cacheKey;
    const openVideo = source.platform === "facebook" ? openFacebookVideo : openInstagramVideo;
    const cache = await videoCache(shortcode).catch(() => {
      throw new VideoRequestError("VidReverse is temporarily unavailable. Try again shortly.", 503);
    });
    if (cache.state === "hit") {
      const references = await (async () => {
        const saved = await referenceFrames(shortcode);
        if (saved.length) return saved;
        const signal = AbortSignal.any([request.signal, AbortSignal.timeout(50_000)]);
        const video = await openVideo(source.id, signal);
        const frames = await rankVideoFrames(video, signal);
        return referenceFrames(shortcode, frames);
      })().catch(() => referenceFrames(shortcode, undefined, 2).catch(() => []));
      return Response.json(promptResult(cleanCachedScript(cache.prompt), references), {
        headers: { ...videoNoStore, "X-VidReverse-Cache": "HIT" },
      });
    }
    if (cache.state === "pending") {
      return Response.json({ status: "processing" }, { status: 202, headers: { ...videoNoStore, "Retry-After": "3" } });
    }
    if (cache.state !== "claimed") throw new Error("Unexpected cache state");

    claim = { shortcode, lease: cache.lease };
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(165_000)]);
    const video = await openVideo(source.id, signal);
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
    return Response.json(promptResult(prompt, references), {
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
