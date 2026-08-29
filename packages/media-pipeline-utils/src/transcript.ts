import { MediaPipelineError } from "./errors.js";

export interface MediaOwnership { channelId: string; projectId: string; }
export interface TimedWord { startMs: number; endMs: number; text: string; confidence?: number; }
export interface TimedTranscriptSegment {
  id: string; startMs: number; endMs: number; text: string; words?: readonly TimedWord[];
}
export interface TimedTranscript extends MediaOwnership {
  sourceAssetId: string; language: string; durationMs: number; segments: readonly TimedTranscriptSegment[];
}

const validRange = (startMs: number, endMs: number, durationMs: number): boolean =>
  Number.isInteger(startMs) && Number.isInteger(endMs) && startMs >= 0 && endMs > startMs && endMs <= durationMs;

export const validateTimedTranscript = (transcript: TimedTranscript): TimedTranscript => {
  if (!transcript.sourceAssetId.trim() || !transcript.channelId.trim() || !transcript.projectId.trim() ||
    !transcript.language.trim() || !Number.isInteger(transcript.durationMs) || transcript.durationMs < 1) {
    throw new MediaPipelineError("INVALID_TRANSCRIPT");
  }
  let previousEnd = 0;
  for (const segment of transcript.segments) {
    if (!segment.id.trim() || !segment.text.trim() || !validRange(segment.startMs, segment.endMs, transcript.durationMs) ||
      segment.startMs < previousEnd) throw new MediaPipelineError("INVALID_TRANSCRIPT");
    let wordEnd = segment.startMs;
    for (const word of segment.words ?? []) {
      if (!word.text.trim() || !validRange(word.startMs, word.endMs, transcript.durationMs) ||
        word.startMs < segment.startMs || word.endMs > segment.endMs || word.startMs < wordEnd ||
        (word.confidence !== undefined && (word.confidence < 0 || word.confidence > 1))) {
        throw new MediaPipelineError("INVALID_TRANSCRIPT");
      }
      wordEnd = word.endMs;
    }
    previousEnd = segment.endMs;
  }
  return transcript;
};
