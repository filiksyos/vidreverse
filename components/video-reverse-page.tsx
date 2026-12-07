import Link from "next/link";
import type { ReactNode } from "react";
import { VideoReverse } from "@/components/video-reverse";

export function VideoReversePage({ initialUrl, examples }: { initialUrl?: string; examples?: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-[#fffdf8] text-zinc-900">
      <nav className="sticky top-0 z-50 border-b-[3px] border-zinc-900 bg-[#fffdf8]">
        <div className="mx-auto flex h-16 max-w-4xl items-center px-3 sm:px-6">
          <Link href="/" aria-label="VidReverse home" className="text-lg font-bold tracking-tight transition-transform hover:-translate-y-0.5 sm:text-xl">
            <span>Vid</span><span className="text-[#d31611]">Reverse</span>
          </Link>
          <a
            href="https://github.com/filiksyos/vidreverse"
            target="_blank"
            rel="noopener noreferrer"
            className="ml-auto inline-flex items-center gap-2 rounded border-2 border-zinc-900 bg-white px-3 py-1.5 text-sm font-semibold shadow-[2px_2px_0_0_#18181b] transition-transform hover:-translate-x-px hover:-translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#d31611]"
          >
            GitHub
          </a>
        </div>
      </nav>

      <main className={`mx-auto flex w-full max-w-4xl flex-1 flex-col items-center gap-6 px-4 sm:px-6 ${examples ? "pt-12" : "py-12"}`}>
        <div className="flex w-full flex-col items-center text-center">
          <h1 className="text-5xl font-extrabold tracking-tighter sm:text-6xl lg:text-7xl">
            Video to Prompt
          </h1>
          <p className="mt-4 max-w-xl text-lg text-zinc-600">
            Turn an Instagram video or Facebook Reel into an AI prompt.
          </p>
        </div>
        <VideoReverse key={initialUrl} initialUrl={initialUrl} />
        {examples}
      </main>
    </div>
  );
}
