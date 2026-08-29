import { MediaPipelineError } from "./errors.js";

export interface SubtitleCue { id: string; startMs: number; endMs: number; text: string; }
export type SubtitleOverlapPolicy = "reject" | "trim-previous";

export const normalizeSubtitleWhitespace = (text: string): string => text
  .replace(/\r\n?/g, "\n").split("\n").map((line) => line.trim().replace(/[ \t]+/g, " "))
  .filter(Boolean).join("\n");

const parseTimestamp = (value: string): number => {
  const match = /^(\d{2}):(\d{2}):(\d{2})[,.](\d{3})$/u.exec(value.trim());
  if (!match) throw new MediaPipelineError("INVALID_SUBTITLE");
  const [, hh, mm, ss, ms] = match.map(Number);
  if (mm! > 59 || ss! > 59) throw new MediaPipelineError("INVALID_SUBTITLE");
  return (((hh! * 60 + mm!) * 60 + ss!) * 1000 + ms!);
};

const formatTimestamp = (timeMs: number): string => {
  if (!Number.isInteger(timeMs) || timeMs < 0) throw new MediaPipelineError("INVALID_SUBTITLE");
  const ms = timeMs % 1000; const totalSeconds = Math.floor(timeMs / 1000);
  const seconds = totalSeconds % 60; const totalMinutes = Math.floor(totalSeconds / 60);
  const minutes = totalMinutes % 60; const hours = Math.floor(totalMinutes / 60);
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
};

export const normalizeSubtitleCues = (
  cues: readonly SubtitleCue[],
  options: { overlapPolicy?: SubtitleOverlapPolicy; minimumDurationMs?: number; sourceDurationMs?: number } = {},
): SubtitleCue[] => {
  const overlapPolicy = options.overlapPolicy ?? "reject";
  const minimum = options.minimumDurationMs ?? 250;
  const normalized = cues.map((cue) => ({ ...cue, text: normalizeSubtitleWhitespace(cue.text) }));
  for (let index = 0; index < normalized.length; index += 1) {
    const cue = normalized[index]!;
    if (!cue.id.trim() || !cue.text || cue.startMs < 0 || cue.endMs <= cue.startMs ||
      cue.endMs - cue.startMs < minimum || (options.sourceDurationMs !== undefined && cue.endMs > options.sourceDurationMs)) {
      throw new MediaPipelineError("INVALID_SUBTITLE");
    }
    const previous = normalized[index - 1];
    if (previous && cue.startMs < previous.endMs) {
      if (overlapPolicy === "reject") throw new MediaPipelineError("INVALID_SUBTITLE");
      if (cue.startMs - previous.startMs < minimum) throw new MediaPipelineError("INVALID_SUBTITLE");
      normalized[index - 1] = { ...previous, endMs: cue.startMs };
    }
  }
  return normalized;
};

export const parseSrt = (input: string, options?: Parameters<typeof normalizeSubtitleCues>[1]): SubtitleCue[] => {
  const blocks = input.trim().replace(/\r\n?/g, "\n").split(/\n{2,}/u);
  if (!input.trim()) return [];
  const cues = blocks.map((block) => {
    const lines = block.split("\n"); const id = lines.shift()?.trim() ?? ""; const timing = lines.shift() ?? "";
    const match = /^(.+?)\s*-->\s*(.+)$/u.exec(timing);
    if (!id || !match || lines.length === 0) throw new MediaPipelineError("INVALID_SUBTITLE");
    return { id, startMs: parseTimestamp(match[1]!), endMs: parseTimestamp(match[2]!), text: lines.join("\n") };
  });
  return normalizeSubtitleCues(cues, options);
};

export const serializeSrt = (cues: readonly SubtitleCue[]): string => normalizeSubtitleCues(cues)
  .map((cue, index) => `${index + 1}\n${formatTimestamp(cue.startMs)} --> ${formatTimestamp(cue.endMs)}\n${cue.text}`)
  .join("\n\n") + (cues.length ? "\n" : "");

export const chunkCaptionText = (text: string, maxCharacters = 42): string[] => {
  if (!Number.isInteger(maxCharacters) || maxCharacters < 2) throw new RangeError("maxCharacters is invalid");
  const words = normalizeSubtitleWhitespace(text).replace(/\n/g, " ").split(" ").filter(Boolean);
  const lines: string[] = [];
  for (const word of words) {
    if (word.length > maxCharacters) { lines.push(word); continue; }
    const current = lines.at(-1);
    if (!current || current.length + 1 + word.length > maxCharacters) lines.push(word);
    else lines[lines.length - 1] = `${current} ${word}`;
  }
  return lines;
};
