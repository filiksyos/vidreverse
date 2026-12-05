import { readReferenceFrame } from "@/lib/reference-frames";

export const runtime = "nodejs";
export const preferredRegion = "iad1";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string; frame: string }> }) {
  const { id, frame } = await params;
  const index = /^([1-3])\.jpg$/.exec(frame);
  if (!index || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)) {
    return new Response(null, { status: 404 });
  }
  try {
    const jpeg = await readReferenceFrame(id, Number(index[1]) - 1);
    if (!jpeg) return new Response(null, { status: 404 });

    return new Response(new Uint8Array(Buffer.from(jpeg, "base64")), {
      headers: {
        "Content-Type": "image/jpeg",
        "Cache-Control": "public, max-age=604800, immutable",
        "Access-Control-Allow-Origin": "*",
        "X-Content-Type-Options": "nosniff",
        "X-Robots-Tag": "noindex",
      },
    });
  } catch {
    return new Response(null, { status: 503 });
  }
}
