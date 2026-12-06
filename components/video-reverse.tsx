"use client";

import { BuildInterest } from "@/components/build-interest";
import Image from "next/image";
import type { ReferenceFrame } from "@/lib/reference-frames";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { VideoGenerationProgress } from "@/components/video-generation-progress";
import { PromptMarkdown } from "@/components/prompt-markdown";
import { parseInstagramReel } from "@/lib/instagram-reel";

const wait = (signal: AbortSignal, milliseconds: number) => new Promise<void>((resolve, reject) => {
  const timer = setTimeout(() => {
    signal.removeEventListener("abort", abort);
    resolve();
  }, milliseconds);
  function abort() {
    clearTimeout(timer);
    reject(signal.reason);
  }
  if (signal.aborted) abort();
  else signal.addEventListener("abort", abort, { once: true });
});

export function VideoReverse({ initialUrl = "" }: { initialUrl?: string }) {
  const [url, setUrl] = useState(initialUrl);
  const [phase, setPhase] = useState<"idle" | "working" | "finalizing">("idle");
  const loading = phase !== "idle";
  const [error, setError] = useState("");
  const [prompt, setPrompt] = useState("");
  const [promptText, setPromptText] = useState("");
  const [references, setReferences] = useState<ReferenceFrame[]>([]);
  const [copyStatus, setCopyStatus] = useState("");
  const resultRef = useRef<HTMLElement>(null);
  const requestRef = useRef<AbortController | null>(null);

  useEffect(() => () => requestRef.current?.abort(), []);
  useEffect(() => {
    if (prompt) resultRef.current?.focus({ preventScroll: true });
  }, [prompt]);

  const generatePrompt = useCallback(async (source: string) => {
    if (requestRef.current) return;
    setError("");
    setPrompt("");
    setPromptText("");
    setReferences([]);
    setCopyStatus("");
    if (!parseInstagramReel(source)) {
      setError("Paste a public Instagram Reel or video link.");
      return;
    }

    const request = new AbortController();
    requestRef.current = request;
    setPhase("working");
    try {
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(225_000)]);
      for (;;) {
        const response = await fetch("/api/video-reverse", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url: source }),
          signal,
        });
        if (response.status === 202) {
          await response.body?.cancel();
          await wait(signal, 3000);
          continue;
        }
        const data = await response.json().catch(() => null);
        if (!response.ok || typeof data?.prompt !== "string") {
          throw new Error(data?.error || "Prompt generation failed. Try again.");
        }
        setPhase("finalizing");
        await wait(request.signal, 400);
        setPrompt(data.prompt);
        setPromptText(typeof data.promptText === "string" ? data.promptText : data.prompt);
        setReferences(Array.isArray(data.references) ? data.references : []);
        break;
      }
    } catch (err) {
      if (!request.signal.aborted) {
        setError(err instanceof Error && err.name !== "TimeoutError"
          ? err.message
          : "This video took too long to process. Try again.");
      }
    } finally {
      requestRef.current = null;
      setPhase("idle");
    }
  }, []);

  useEffect(() => {
    if (!initialUrl) return;
    const frame = requestAnimationFrame(() => void generatePrompt(initialUrl));
    return () => cancelAnimationFrame(frame);
  }, [generatePrompt, initialUrl]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void generatePrompt(url.trim());
  }

  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopyStatus("Copied!");
    } catch {
      setCopyStatus("Select the prompt text to copy it.");
    }
  }

  return (
    <>
      <div className="flex w-full max-w-2xl flex-col gap-3">
        <div className="relative w-full">
          <div className="pointer-events-none absolute inset-0 translate-x-2 translate-y-2 rounded-xl bg-zinc-900" />
          <form onSubmit={submit} className="relative rounded-xl border-[3px] border-zinc-900 bg-[#fff4da] p-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-stretch">
              <div className="relative min-w-0 flex-1">
                <div className="pointer-events-none absolute inset-0 translate-x-1 translate-y-1 rounded bg-zinc-900" />
                <label htmlFor="video-url" className="sr-only">Instagram Reel or video link</label>
                <input
                  id="video-url"
                  name="videoUrl"
                  type="url"
                  autoComplete="off"
                  maxLength={2048}
                  placeholder="https://www.instagram.com/reel/…"
                  value={url}
                  onChange={(event) => {
                    setUrl(event.target.value);
                    setError("");
                  }}
                  disabled={loading}
                  required
                  className="relative z-10 w-full rounded border-[3px] border-zinc-900 bg-white px-4 py-3 text-base placeholder-zinc-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#d31611]"
                />
              </div>
              <div className="group relative w-full shrink-0 sm:w-auto">
                <div className="pointer-events-none absolute inset-0 translate-x-1 translate-y-1 rounded bg-zinc-800" />
                <button
                  type="submit"
                  aria-busy={loading}
                  disabled={loading}
                  className="relative z-10 flex w-full items-center justify-center gap-2 rounded border-[3px] border-zinc-900 bg-[#d31611] px-6 py-3 font-medium text-white transition-transform group-hover:-translate-x-px group-hover:-translate-y-px disabled:translate-none disabled:bg-[#b5120e] sm:min-w-[10rem]"
                >
                  {loading && <span aria-hidden className="size-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />}
                  {loading ? "Processing…" : "Get Prompt"}
                </button>
              </div>
            </div>
            {loading && <VideoGenerationProgress finalizing={phase === "finalizing"} />}
            {error && <p role="alert" className="mt-4 text-sm font-medium text-red-800">{error}</p>}
          </form>
        </div>
      </div>

      {prompt && (
        <div className="relative mt-6 w-full max-w-2xl">
          <div className="pointer-events-none absolute inset-0 translate-x-2 translate-y-2 rounded-xl bg-zinc-900" />
          <section ref={resultRef} tabIndex={-1} aria-labelledby="prompt-title" className="relative rounded-xl border-[3px] border-zinc-900 bg-[#fafafa] p-6">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <h2 id="prompt-title" className="text-sm font-semibold text-zinc-700">Video recreation prompt</h2>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={copyPrompt}
                  aria-label="Copy prompt"
                  className="rounded border-[3px] border-zinc-900 bg-[#ffc480] px-3 py-1.5 text-xs font-medium shadow-[2px_2px_0_0_#18181b] transition-transform hover:-translate-x-px hover:-translate-y-px"
                >
                  {copyStatus === "Copied!" ? copyStatus : "Copy"}
                </button>
                <BuildInterest />
              </div>
            </div>
            <span role="status" className={copyStatus.startsWith("Select") ? "mb-2 block text-sm" : "sr-only"}>{copyStatus}</span>
            <div className="max-h-[min(70vh,32rem)] overflow-auto rounded-lg border border-zinc-200 bg-white p-4 text-sm leading-relaxed wrap-break-word text-zinc-800">
              <PromptMarkdown>{promptText}</PromptMarkdown>
            </div>
            {references.length > 0 && (
              <div className="mt-4">
                <h3 className="mb-2 text-sm font-semibold text-zinc-700">Reference frames</h3>
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                  {references.map(({ seconds, url }) => (
                    <a
                      key={url}
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-w-0 flex-1 overflow-hidden rounded-lg border border-zinc-200 bg-white text-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#d31611]"
                    >
                      <Image
                        src={url}
                        alt={`Reference frame at ${seconds.toFixed(1)} seconds`}
                        width={188}
                        height={120}
                        className="h-20 w-full bg-zinc-100 object-contain sm:h-28"
                        unoptimized
                      />
                      <span className="block px-1 py-1 text-xs font-medium text-zinc-700">{seconds.toFixed(1)}s</span>
                    </a>
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>
      )}
    </>
  );
}
