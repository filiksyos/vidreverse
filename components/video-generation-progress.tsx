"use client";

import { useEffect, useState } from "react";

const steps = [
  "Watching the video",
  "Transcribing speech",
  "Extracting reference frames",
  "Understanding the sequence of events",
  "Forming the script",
];

const ellipsis = ["", ".", "..", "..."];

export function VideoGenerationProgress({ finalizing }: { finalizing: boolean }) {
  const [step, setStep] = useState(0);
  const [dots, setDots] = useState(0);

  useEffect(() => {
    if (finalizing) return;

    const stepsTimer = window.setInterval(() => {
      setStep((current) => Math.min(current + 1, steps.length - 1));
    }, 3000);
    const ellipsisTimer = window.setInterval(() => {
      setDots((current) => (current + 1) % ellipsis.length);
    }, 450);

    return () => {
      window.clearInterval(stepsTimer);
      window.clearInterval(ellipsisTimer);
    };
  }, [finalizing]);

  return (
    <p role="status" className="mt-4 min-h-5 text-sm text-zinc-700">
      {finalizing ? "Reverse engineering prompt" : steps[step]}
      <span aria-hidden="true" className="inline-block min-w-5 font-mono tabular-nums">
        {finalizing ? "…" : ellipsis[dots]}
      </span>
    </p>
  );
}
