// Whisper can emit subtitle music cues or long runs of symbols over an instrumental.
export function speechText(raw: string) {
  const text = raw
    .replace(/\[(?:music|instrumental(?: music)?|background music|silence|applause)\]|\((?:music|instrumental(?: music)?|background music|silence|applause)\)/gi, " ")
    .replace(/[~～♪♫♬\\](?:\s*[~～♪♫♬\\])+/gu, " ")
    .trim();
  return /[\p{L}\p{N}]/u.test(text) ? text : "";
}

export const noClearSpeech = "No intelligible speech was detected. Leave the spoken script empty.";

// Older cache entries contain the full transcript followed by a second, timestamped copy.
export function cleanCachedScript(prompt: string) {
  const marker = "\n\n## Spoken script\n\n";
  const start = prompt.lastIndexOf(marker);
  if (start < 0) return prompt;
  const prefix = prompt.slice(0, start) + marker;
  const appendix = prompt.slice(start + marker.length);
  if (!appendix.startsWith("Read the source transcription below word for word,")) return prompt;
  const split = appendix.indexOf("\n\n");
  if (split < 0) return prompt;
  const [script, timing] = appendix.slice(split + 2).split("\n\n### Speech timing\n\n");
  const text = speechText(script);
  const lines = (timing ?? "").split("\n").flatMap(line => {
    const match = line.match(/^(- .*? — )(.*)$/);
    const words = match && speechText(match[2]);
    return words ? [match[1] + words] : [];
  });
  if (!text && !lines.length) return prefix + noClearSpeech;
  const words = text || lines.map(line => line.slice(line.indexOf(" — ") + 3)).join(" ");
  return prefix + appendix.slice(0, split + 2) + words + (lines.length ? "\n\n### Speech timing\n\n" + lines.join("\n") : "");
}
