"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { reelExamples } from "@/lib/reel-examples";

const reducedMotionQuery = "(prefers-reduced-motion: reduce)";

function subscribeToReducedMotion(callback: () => void) {
  const media = window.matchMedia(reducedMotionQuery);
  media.addEventListener("change", callback);
  return () => media.removeEventListener("change", callback);
}

function ReelExampleStrip({ duplicate = false }: { duplicate?: boolean }) {
  return (
    <ul
      aria-hidden={duplicate || undefined}
      data-reel-duplicate={duplicate || undefined}
      className="flex shrink-0 gap-3 px-1 pb-2 pr-3"
    >
      {reelExamples.map(({ shortcode, creator, title }) => (
        <li key={shortcode} className="relative aspect-9/16 w-36 shrink-0 overflow-hidden rounded-md border-2 border-zinc-900 bg-zinc-900 shadow-[2px_2px_0_0_#18181b] sm:w-40">
          <video
            aria-hidden="true"
            className="absolute inset-0 size-full object-cover"
            src={`/examples/${shortcode}.mp4`}
            poster={`/examples/${shortcode}.jpg`}
            preload="none"
            muted
            loop
            playsInline
          />
          <Link
            aria-label={`Get prompt for ${title}`}
            href={`/reels/${shortcode}`}
            prefetch={false}
            tabIndex={duplicate ? -1 : undefined}
            onMouseDown={duplicate ? (event) => event.preventDefault() : undefined}
            className="absolute top-2 left-2 rounded border-2 border-zinc-900 bg-white px-2.5 py-1.5 text-sm font-bold text-zinc-900 shadow-[2px_2px_0_0_#18181b] transition-colors hover:bg-[#d31611] hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            Get Prompt <span aria-hidden>↗</span>
          </Link>
          <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-linear-to-t from-black via-black/60 to-transparent px-2.5 pt-7 pb-2 text-white">
            <div className="text-sm leading-tight font-bold">{title}</div>
            <a
              href={`https://www.instagram.com/reel/${shortcode}/`}
              target="_blank"
              rel="noopener noreferrer"
              tabIndex={duplicate ? -1 : undefined}
              onMouseDown={duplicate ? (event) => event.preventDefault() : undefined}
              className="pointer-events-auto text-xs text-white underline-offset-2 hover:underline focus-visible:underline"
            >
              @{creator}
            </a>
          </div>
        </li>
      ))}
    </ul>
  );
}

export function ReelExamples() {
  const viewport = useRef<HTMLDivElement>(null);
  const reducedMotion = useSyncExternalStore(
    subscribeToReducedMotion,
    () => window.matchMedia(reducedMotionQuery).matches,
    () => false,
  );
  const [userPlaying, setUserPlaying] = useState<boolean | null>(null);
  const playing = userPlaying ?? !reducedMotion;

  useEffect(() => {
    const videos = viewport.current?.querySelectorAll("video");
    if (!videos || !playing) return;

    const observer = new IntersectionObserver((entries) => {
      for (const { target, isIntersecting } of entries) {
        const video = target as HTMLVideoElement;
        if (isIntersecting) {
          void video.play().catch(() => {});
        } else {
          video.pause();
        }
      }
    }, { threshold: 0.15 });
    videos.forEach((video) => observer.observe(video));

    return () => {
      observer.disconnect();
      videos.forEach((video) => video.pause());
    };
  }, [playing]);

  return (
    <section aria-labelledby="reel-examples-title" className="mt-5 w-full min-w-0 max-w-2xl">
      <div className="mb-3 flex items-center justify-between gap-3 px-1">
        <h2 id="reel-examples-title" className="text-lg font-bold tracking-tight">Try example Reels</h2>
        <button
          type="button"
          onClick={() => setUserPlaying(!playing)}
          className="shrink-0 rounded border border-zinc-400 px-2.5 py-1 text-xs font-semibold hover:border-zinc-900 hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#d31611]"
        >
          {playing ? "Pause previews" : "Play previews"}
        </button>
      </div>
      <div
        ref={viewport}
        className="reel-examples-viewport"
        data-paused={!playing}
        data-user-played={userPlaying === true}
      >
        <div className="reel-examples-track flex w-max">
          <ReelExampleStrip />
          <ReelExampleStrip duplicate />
        </div>
      </div>
    </section>
  );
}
