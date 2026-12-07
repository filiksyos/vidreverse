import { execFile } from "node:child_process";
import { createWriteStream } from "node:fs";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import ffmpegPath from "ffmpeg-static";
import { VideoRequestError } from "./instagram-video";

const run = promisify(execFile);
export const maxSourceBytes = 80 * 1024 * 1024;
const largeVideoBytes = 14 * 1024 * 1024;
const maxLargeVideoSeconds = 300;
const inputOptions = ["-protocol_whitelist", "file", "-f", "mov"];

export const videoTooLarge = () => new VideoRequestError("This video is over 80 MB. Try a shorter clip.", 413);
const invalidVideo = () => new VideoRequestError("This video could not be read as an MP4. Try another post.", 422);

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

  const processMedia = (args: string[], timeout = 15_000) => run(ffmpeg, [
    "-hide_banner", "-loglevel", "error", "-nostdin", "-threads", "2", "-filter_threads", "2", ...args,
  ], { signal, timeout });
  const interval = Math.max(1, Math.ceil(duration / 120));
  const frameCount = Math.ceil(duration / interval);
  const audioPath = join(directory, "speech.mp3");
  try {
    await processMedia([
      ...input, "-map", "0:v:0", "-an",
      "-vf", `tpad=stop_mode=clone:stop_duration=${interval},fps=1/${interval}:start_time=0:round=near,scale=w='min(768,iw)':h='min(768,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1`,
      "-frames:v", String(frameCount), "-threads", "1", "-q:v", "3", join(directory, "frame-%03d.jpg"),
    ], 38_000);
    const names = (await readdir(directory)).filter((name) => /^frame-\d+\.jpg$/.test(name)).sort();
    const frames = await Promise.all(names.map(async (name, index) => ({
      seconds: index * interval,
      image: await readFile(join(directory, name)),
    })));
    if (!frames.length) throw invalidVideo();

    let audio: Buffer | null = null;
    const speechWindows: { start: number; end: number; audio: Buffer }[] = [];
    if (hasAudio && !framesOnly) {
      await processMedia([...input, "-map", "0:a:0", "-vn", "-ac", "1", "-ar", "16000", "-b:a", "48k", audioPath]);
      audio = await readFile(audioPath);
      if (duration > 12) {
        const segmentsPath = join(directory, "speech-segments.csv");
        await processMedia([
          "-protocol_whitelist", "file", "-f", "mp3", "-i", audioPath,
          "-map", "0:a:0", "-c", "copy", "-f", "segment", "-segment_format", "mp3",
          "-segment_time", String(Math.max(8, Math.ceil(duration / 20))),
          "-reset_timestamps", "1", "-segment_list", segmentsPath, join(directory, "speech-%03d.mp3"),
        ]);
        for (const line of (await readFile(segmentsPath, "utf8")).trim().split("\n")) {
          const [name, start, end] = line.split(",");
          if (/^speech-\d+\.mp3$/.test(name) && Number(end) > Number(start)) {
            speechWindows.push({ start: Number(start), end: Number(end), audio: await readFile(join(directory, name)) });
          }
        }
      }
    }
    console.info("[vidreverse] prepared video timeline", { frames: frames.length, interval, duration, hasAudio });
    return { frames, duration, audio, speechWindows };
  } catch (error) {
    signal.throwIfAborted();
    console.warn("[vidreverse] media extraction failed", error instanceof Error ? error.name : "unknown");
    throw new VideoRequestError("VidReverse could not read the frames or audio. Try another video.", 422);
  }
}

export async function prepareVideo(video: Response, signal: AbortSignal, { framesOnly = false } = {}) {
  if (!video.body) throw new VideoRequestError("The source returned an empty video.", 502);
  if (Number(video.headers.get("content-length")) > maxSourceBytes) {
    await video.body.cancel();
    throw videoTooLarge();
  }
  const directory = await mkdtemp(join(tmpdir(), "vidreverse-"));
  try {
    const source = join(directory, "source.mp4");
    let bytes = 0;
    const limit = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        bytes += chunk.length;
        if (bytes > maxSourceBytes) done(videoTooLarge());
        else done(null, chunk);
      },
    });
    try {
      await pipeline(Readable.fromWeb(video.body as import("node:stream/web").ReadableStream), limit, createWriteStream(source), { signal });
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof VideoRequestError) throw error;
      throw new VideoRequestError("The source interrupted the video download. Try again shortly.", 502);
    }
    if (!bytes) throw new VideoRequestError("The source returned an empty video.", 502);
    return await extractMedia(source, directory, bytes, signal, framesOnly);
  } finally {
    await rm(directory, { recursive: true, force: true }).catch(() => {});
  }
}
