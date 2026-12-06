"use client";

import { useRef, useState, type FormEvent } from "react";

function record(id: string, email?: string, price?: number | null) {
  return fetch("/api/build-interest", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, email, price }),
    keepalive: true,
  });
}

export function BuildInterest() {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useRef("");
  const [email, setEmail] = useState("");
  const [price, setPrice] = useState<number | null>(null);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");

  function open() {
    if (!id.current) {
      id.current = crypto.randomUUID();
      void record(id.current).catch(() => {});
    }
    dialog.current?.showModal();
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (status === "saving" || (!email.trim() && price === null)) return;
    setStatus("saving");
    const result = await record(id.current, email.trim() || undefined, price).catch(() => null);
    setStatus(result?.ok ? "saved" : "error");
  }

  return (
    <>
      <button type="button" onClick={open} className="rounded border-[3px] border-zinc-900 bg-[#d31611] px-3 py-1.5 text-xs font-semibold text-white shadow-[2px_2px_0_0_#18181b]">Build</button>
      <dialog ref={dialog} aria-labelledby="build-title" className="fixed inset-0 m-auto w-[min(24rem,92vw)] rounded-xl border-[3px] border-zinc-900 bg-[#fffdf8] p-5 text-zinc-900 shadow-[5px_5px_0_0_#18181b] backdrop:bg-black/45">
        <div className="flex items-center justify-between gap-3">
          <h2 id="build-title" className="text-lg font-bold">Build is coming soon</h2>
          <button type="button" onClick={() => dialog.current?.close()} aria-label="Close" className="px-2 text-2xl">×</button>
        </div>
        {status === "saved" ? <p role="status" className="mt-3">{email.trim() ? "You’re on the list. We’ll email you when Build launches." : "Thanks for sharing your price."}</p> : (
          <form onSubmit={submit} className="mt-3 grid gap-4">
            <p className="text-sm">We’re aiming to release Build in a couple of hours. Leave your email to hear when Build launches.</p>
            <label className="grid gap-1 text-sm font-semibold">Email (optional)
              <input type="email" autoComplete="email" maxLength={254} placeholder="you@example.com" value={email} onChange={e => setEmail(e.target.value)} className="rounded border-2 border-zinc-900 bg-white px-3 py-2 font-normal" />
            </label>
            <label className="grid gap-2 text-sm font-semibold">How much would you pay per build?
              <input type="range" min={0} max={50} step={1} value={price ?? 0} onChange={e => setPrice(Number(e.target.value))} onPointerUp={e => setPrice(Number(e.currentTarget.value))} onKeyUp={e => { if (e.key === "Home" || e.key === "ArrowLeft") setPrice(Number(e.currentTarget.value)); }} className="w-full accent-[#d31611]" />
              <span className="text-xs font-normal">{price === null ? "Optional · $0–$50+ USD" : price === 50 ? "$50+ USD" : `$${price} USD`}</span>
            </label>
            {status === "error" && <p role="alert" className="text-sm text-red-800">Couldn’t save your response. Please try again.</p>}
            <button disabled={status === "saving" || (!email.trim() && price === null)} className="rounded border-2 border-zinc-900 bg-[#d31611] px-3 py-2 font-semibold text-white disabled:opacity-50">{status === "saving" ? "Saving…" : email.trim() ? "Notify me" : "Submit feedback"}</button>
          </form>
        )}
      </dialog>
    </>
  );
}
