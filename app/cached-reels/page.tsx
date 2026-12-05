import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PromptMarkdown } from "@/components/prompt-markdown";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Cached reels | VidReverse",
  robots: { index: false, follow: false },
};

const pageSize = 12;
const dateFormat = new Intl.DateTimeFormat("en", {
  dateStyle: "medium",
  timeZone: "Africa/Nairobi",
});

type CachePage = {
  total: number;
  entries: { shortcode: string; expiresAt: string }[];
  selected: string | null;
  prompt: string | null;
};

async function getCachedReels(page: number, shortcode: string | null) {
  const { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, VIDREVERSE_CACHE_VIEW_TOKEN, VERCEL_ENV } = process.env;
  if (VERCEL_ENV === "production" || !SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY || !VIDREVERSE_CACHE_VIEW_TOKEN) {
    notFound();
  }

  const response = await fetch(new URL("/rest/v1/rpc/vidreverse_cached_reels", SUPABASE_URL), {
    method: "POST",
    headers: { apikey: SUPABASE_PUBLISHABLE_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({
      p_token: VIDREVERSE_CACHE_VIEW_TOKEN,
      p_offset: (page - 1) * pageSize,
      p_shortcode: shortcode,
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) {
    console.warn("[vidreverse] cached reels request failed", response.status);
    throw new Error("The prompt cache is temporarily unavailable.");
  }
  return await response.json() as CachePage;
}

function pageHref(page: number, reel?: string) {
  const params = new URLSearchParams({ page: String(page) });
  if (reel) params.set("reel", reel);
  return `/cached-reels?${params}`;
}

export default async function CachedReelsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string | string[]; reel?: string | string[] }>;
}) {
  const params = await searchParams;
  const rawPage = typeof params.page === "string" ? Number(params.page) : 1;
  const page = Number.isInteger(rawPage) && rawPage >= 1 && rawPage <= 178_956_970 ? rawPage : 1;
  const reel = typeof params.reel === "string" && /^[A-Za-z0-9_-]{5,32}$/.test(params.reel) ? params.reel : null;
  const cached = await getCachedReels(page, reel);
  const pages = Math.max(1, Math.ceil(cached.total / pageSize));
  if (page > pages) notFound();

  return (
    <main className="mx-auto min-h-screen max-w-7xl px-4 py-8 sm:px-6 sm:py-12">
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4 border-b-[3px] border-zinc-900 pb-5">
        <div>
          <h1 className="text-4xl font-extrabold tracking-tighter sm:text-5xl">Cached reels</h1>
          <p className="mt-2 text-sm text-zinc-600">
            {cached.total} {cached.total === 1 ? "cached prompt" : "cached prompts"}
          </p>
        </div>
        <Link href="/" className="text-sm font-semibold underline underline-offset-4">VidReverse</Link>
      </header>

      {cached.selected && cached.prompt ? (
        <div className="grid gap-6 lg:grid-cols-[15rem_minmax(0,1fr)]">
          <aside aria-label="Cached reels" className="min-w-0">
            <ul className="divide-y divide-zinc-200 rounded-xl border-[3px] border-zinc-900 bg-white">
              {cached.entries.map(({ shortcode, expiresAt }) => {
                const selected = shortcode === cached.selected;
                return (
                  <li key={shortcode} className="first:rounded-t-lg last:rounded-b-lg">
                    <Link
                      href={pageHref(page, shortcode)}
                      aria-current={selected ? "page" : undefined}
                      className={`block rounded-lg px-4 py-2.5 hover:bg-amber-50 ${selected ? "bg-[#fff4da] font-bold" : ""}`}
                    >
                      <span className="block font-mono text-sm">{shortcode}</span>
                      <span className="block text-xs font-normal text-zinc-600">
                        Expires {dateFormat.format(new Date(expiresAt))}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
            {pages > 1 && (
              <nav aria-label="Cache pages" className="mt-4 flex items-center justify-between gap-3 text-sm">
                {page > 1 ? <Link href={pageHref(page - 1)} className="underline">Previous</Link> : <span />}
                <span>{page} of {pages}</span>
                {page < pages ? <Link href={pageHref(page + 1)} className="underline">Next</Link> : <span />}
              </nav>
            )}
          </aside>

          <article className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(16rem,22rem)_minmax(0,1fr)]">
            <section className="min-w-0 rounded-xl border-[3px] border-zinc-900 bg-white p-3">
              <iframe
                key={cached.selected}
                src={`https://www.instagram.com/p/${cached.selected}/embed/`}
                title={`Instagram video ${cached.selected}`}
                loading="lazy"
                allow="encrypted-media; fullscreen; picture-in-picture"
                allowFullScreen
                referrerPolicy="strict-origin-when-cross-origin"
                className="h-[min(35rem,75vh)] w-full rounded-lg bg-zinc-100"
              />
              <a
                href={`https://www.instagram.com/p/${cached.selected}/`}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-2 inline-block text-sm font-semibold underline underline-offset-4"
              >
                Open on Instagram
              </a>
            </section>
            <section className="min-w-0 rounded-xl border-[3px] border-zinc-900 bg-white p-5">
              <h2 className="mb-4 text-lg font-bold">Video recreation prompt</h2>
              <div className="wrap-break-word text-sm leading-relaxed">
                <PromptMarkdown>{cached.prompt}</PromptMarkdown>
              </div>
            </section>
          </article>
        </div>
      ) : (
        <p className="text-zinc-600">There are no active cached prompts.</p>
      )}
    </main>
  );
}
