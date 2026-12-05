import sharp from "sharp";

export type ReferenceFrame = { seconds: number; url: string };

type Frame = { seconds: number; image: Buffer };
type SavedFrames = { id: string; timestamps: number[] };

async function referenceRequest<T>(params: Record<string, unknown>) {
  const { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, VIDREVERSE_CACHE_TOKEN } = process.env;
  if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY || !VIDREVERSE_CACHE_TOKEN) {
    throw new Error("Reference frame storage is unavailable");
  }
  const response = await fetch(new URL("/rest/v1/rpc/vidreverse_reference_frames", SUPABASE_URL), {
    method: "POST",
    headers: { apikey: SUPABASE_PUBLISHABLE_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ p_token: VIDREVERSE_CACHE_TOKEN, ...params }),
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error(`Reference frame storage returned ${response.status}`);
  return await response.json() as T | null;
}

export async function referenceFrames(shortcode: string, frames?: Frame[]): Promise<ReferenceFrame[]> {
  let photos: { seconds: number; jpeg: string }[] | undefined;
  if (frames?.length) {
    const selected = [...new Set([0, Math.floor((frames.length - 1) / 2), frames.length - 1])];
    photos = await Promise.all(selected.map(async (index) => {
      const { seconds, image } = frames[index];
      const jpeg = await sharp(image).resize({
        width: 576,
        height: 576,
        fit: "inside",
        withoutEnlargement: true,
      }).jpeg({ quality: 70 }).toBuffer();
      return { seconds, jpeg: jpeg.toString("base64") };
    }));
    photos = photos.filter((frame) => frame.jpeg.length <= 140_000);
  }

  const saved = await referenceRequest<SavedFrames>({
    p_shortcode: shortcode,
    ...(photos?.length ? { p_frames: photos } : {}),
  });

  return saved?.timestamps.map((seconds, index) => ({
    seconds,
    url: `https://vidreverse.com/reference/${saved.id}/${index + 1}.jpg`,
  })) ?? [];
}

export function readReferenceFrame(id: string, index: number) {
  return referenceRequest<string>({ p_set: id, p_index: index });
}

export function promptWithReferences(prompt: string, references: ReferenceFrame[]) {
  if (!references.length) return prompt;
  return [
    "## Visual reference frames",
    "",
    "Use these images to study framing, lighting, color, and composition. Create an original video with a similar visual feel and fresh assets.",
    "",
    "- **For code-based video:** Rebuild the scene with shapes, layouts, typography, and animation in code. Draw or source your own assets. Do not display, trace, or load the reference JPEGs in the rendered video.",
    "- **For generative video:** Use these as visual inspiration. Generate a fresh opening frame and animate the new scene. Avoid using a reference as the first frame, background, texture, or still image with only one element moving.",
    ...references.map(({ seconds, url }) => `- [Reference at ${seconds.toFixed(1)}s](${url})`),
    "",
    prompt,
  ].join("\n");
}
