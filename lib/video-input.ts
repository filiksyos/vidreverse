import { execFile } from "node:child_process";
import { createWriteStream } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import ffmpegPath from "ffmpeg-static";
import { VideoRequestError } from "./instagram-video";

const run = promisify(execFile);
const maxSourceBytes = 80 * 1024 * 1024;
const largeVideoBytes = 14 * 1024 * 1024;
const maxLargeVideoSeconds = 300;
const inputOptions = ["-protocol_whitelist", "file", "-f", "mov"];

const tooLarge = () => new VideoRequestError("This Instagram video is over 80 MB. Try a shorter clip.", 413);
const invalidVideo = () => new VideoRequestError("This Instagram video could not be read as an MP4. Try another post.", 422);

async function extractMedia(source: string, directory: string, bytes: number, signal: AbortSignal, framesOnly: boolean) {
  if (!ffmpegPath) throw new VideoRequestError("Video processing is temporarily unavailable.", 503);
  const ffmpeg = ffmpegPath;
  const input = [...inputOptions, "-i", source];
  let duration: number;
  let hasAudio: boolean;
  try {
    const { stderr } = await run(ffmpeg, [
      "-hide_banner", "-nostdin", ...input, "-map", "0:v:0", "-t", "0", "-c:v", "copy", "-f", "null", "-",
    ], { signal, timeout: 10_000 });
    const metadata = stderr.split(/^(?:Stream mapping:|Output #)/m)[0];
    const time = /^\s*Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?),/m.exec(metadata);
    if (!time) throw invalidVideo();
    duration = Number(time[1]) * 3600 + Number(time[2]) * 60 + Number(time[3]);
    hasAudio = /^\s*Stream #0:\d+[^\r\n]*: Audio:/m.test(metadata);
  } catch {
    signal.throwIfAborted();
    throw invalidVideo();
  }
  if (!Number.isFinite(duration) || duration <= 0) throw invalidVideo();
  if (bytes > largeVideoBytes && duration > maxLargeVideoSeconds) {
    throw new VideoRequestError("Videos over 14 MB need to be 5 minutes or shorter. Try a shorter clip.", 422);
  }

  const processMedia = (args: string[]) => run(ffmpeg, [
    "-hide_banner", "-loglevel", "error", "-nostdin", "-threads", "2", "-filter_threads", "2", ...args,
  ], { signal, timeout: 15_000 });
  const frameCount = Math.min(framesOnly ? 3 : 16, Math.ceil(duration / 2));
  const timestamps = Array.from({ length: frameCount }, (_, index) => (duration * (index + 0.5)) / frameCount);
  const frames = [];
  const audioPath = join(directory, "speech.mp3");
  try {
    for (let index = 0; index < timestamps.length; index += 2) {
      const batch = await Promise.allSettled(timestamps.slice(index, index + 2).map(async (seconds, offset) => {
        const path = join(directory, `frame-${index + offset}.jpg`);
        await processMedia([
          "-ss", String(seconds), ...input, "-map", "0:v:0", "-frames:v", "1",
          "-vf", "scale=w='min(768,iw)':h='min(768,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1",
          "-threads", "1", "-q:v", "3", path,
        ]);
        return { seconds, image: await readFile(path) };
      }));
      for (const frame of batch) {
        if (frame.status === "fulfilled") frames.push(frame.value);
      }
      signal.throwIfAborted();
    }
    if (!frames.length) throw invalidVideo();
    if (hasAudio && !framesOnly) {
      await processMedia([...input, "-map", "0:a:0", "-vn", "-ac", "1", "-ar", "16000", "-b:a", "48k", audioPath]);
    }
    const audio = hasAudio && !framesOnly ? await readFile(audioPath) : null;
    console.info("[vidreverse] prepared video", { frames: frames.length, duration, hasAudio });
    return { frames, duration, audio };
  } catch (error) {
    signal.throwIfAborted();
    console.warn("[vidreverse] media extraction failed", error instanceof Error ? error.name : "unknown");
    throw new VideoRequestError("VidReverse could not read the frames or audio. Try another video.", 422);
  }
}

export async function prepareVideo(video: Response, signal: AbortSignal, { framesOnly = false } = {}) {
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
    return await extractMedia(source, directory, bytes, signal, framesOnly);
  } finally {
    await rm(directory, { recursive: true, force: true }).catch(() => {});
  }
}
