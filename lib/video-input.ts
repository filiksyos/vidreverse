import { execFile } from "node:child_process";
import { createWriteStream } from "node:fs";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import ffmpegPath from "ffmpeg-static";
import { VideoRequestError } from "./instagram-video";

const run = promisify(execFile);
const maxSourceBytes = 80 * 1024 * 1024;
const maxInlineBytes = 14 * 1024 * 1024;
const maxCompressedSeconds = 300;

const tooLarge = () => new VideoRequestError("This Instagram video is over 80 MB. Try a shorter clip.", 413);
const invalidVideo = () => new VideoRequestError("This Instagram video could not be read as an MP4. Try another post.", 422);

async function compressVideo(source: string, destination: string, signal: AbortSignal) {
  if (!ffmpegPath) throw new VideoRequestError("Large-video processing is temporarily unavailable.", 503);
  const ffmpeg = ffmpegPath;
  const input = ["-hide_banner", "-nostdin", "-protocol_whitelist", "file", "-f", "mov", "-i", source];
  let seconds: number;
  try {
    const { stderr } = await run(ffmpeg, [...input, "-map", "0:v:0", "-t", "0", "-c:v", "copy", "-f", "null", "-"], {
      signal, timeout: 10_000,
    });
    const time = /^\s*Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?),/m.exec(stderr);
    if (!time) throw invalidVideo();
    seconds = Number(time[1]) * 3600 + Number(time[2]) * 60 + Number(time[3]);
  } catch {
    signal.throwIfAborted();
    throw invalidVideo();
  }
  if (!Number.isFinite(seconds) || seconds <= 0) throw invalidVideo();
  if (seconds > maxCompressedSeconds) {
    throw new VideoRequestError("Videos over 14 MB need to be 5 minutes or shorter so VidReverse can compress them.", 422);
  }

  // Reserve space for the soundtrack, MP4 overhead, and the model's encoded request.
  const videoKbps = Math.min(1000, Math.floor((11 * 1024 * 1024 * 8) / (seconds * 1000)) - 64);
  try {
    await run(ffmpeg, [
      ...input.slice(0, 2), "-loglevel", "error", "-filter_threads", "2", "-threads", "2", ...input.slice(2),
      "-map", "0:v:0", "-map", "0:a:0?",
      "-vf", "scale=w='min(640,iw)':h='min(640,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,fps=12,setsar=1",
      "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-threads", "2",
      "-b:v", `${videoKbps}k`, "-maxrate", `${videoKbps}k`, "-bufsize", `${2 * videoKbps}k`,
      "-c:a", "aac", "-b:a", "48k", "-ac", "1", "-movflags", "+faststart", destination,
    ], { signal, timeout: 55_000 });
  } catch (error) {
    signal.throwIfAborted();
    console.warn("[vidreverse] compression failed", error instanceof Error ? error.name : "unknown");
    throw new VideoRequestError("VidReverse could not prepare this large video. Try a shorter clip.", 422);
  }
  const compressedSize = (await stat(destination)).size;
  if (!compressedSize || compressedSize > maxInlineBytes) {
    throw new VideoRequestError("This video is still too large after compression. Try a shorter clip.", 413);
  }
  console.info("[vidreverse] compressed video", { bytes: compressedSize, seconds });
  return readFile(destination);
}

export async function prepareVideo(video: Response, signal: AbortSignal) {
  if (!video.body) throw new VideoRequestError("Instagram returned an empty video.", 502);
  if (Number(video.headers.get("content-length")) > maxSourceBytes) {
    await video.body.cancel();
    throw tooLarge();
  }
  const directory = await mkdtemp(join(tmpdir(), "vidreverse-"));
  try {
    const source = join(directory, "source.mp4");
    let bytes = 0;
    const limit = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        bytes += chunk.length;
        if (bytes > maxSourceBytes) done(tooLarge());
        else done(null, chunk);
      },
    });
    try {
      await pipeline(Readable.fromWeb(video.body as import("node:stream/web").ReadableStream), limit, createWriteStream(source), { signal });
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof VideoRequestError) throw error;
      throw new VideoRequestError("Instagram interrupted the video download. Try again shortly.", 502);
    }
    if (!bytes) throw new VideoRequestError("Instagram returned an empty video.", 502);
    return bytes <= maxInlineBytes ? await readFile(source) : await compressVideo(source, join(directory, "compressed.mp4"), signal);
  } finally {
    await rm(directory, { recursive: true, force: true }).catch(() => {});
  }
}
