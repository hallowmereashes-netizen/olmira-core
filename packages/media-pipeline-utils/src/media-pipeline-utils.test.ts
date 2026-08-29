import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { AuthenticatedGenerationContext } from "@olmira/core-provider-connectors/server";
import { calculateMediaRect, targetDimensions } from "./crop.js";
import { deterministicClipId, extractChildClip, validateClipRange } from "./clip.js";
import { MediaPipelineError } from "./errors.js";
import { MediaPathPolicy, type MediaFileSystem } from "./path-policy.js";
import { parseFfprobeJson, probeMedia } from "./probe.js";
import { nodeProcessRunner, type ProcessRunner } from "./process-runner.js";
import { chunkCaptionText, normalizeSubtitleCues, normalizeSubtitleWhitespace, parseSrt, serializeSrt } from "./subtitles.js";
import { validateTimedTranscript, type TimedTranscript } from "./transcript.js";
import { validateWorkerRequest, validateWorkerResponse, type TranscriptionWorkerRequest } from "./worker-contract.js";

const videoJson = JSON.stringify({
  streams: [
    { codec_type: "video", codec_name: "h264", width: 1920, height: 1080, avg_frame_rate: "30000/1001", duration: "10" },
    { codec_type: "audio", codec_name: "aac", sample_rate: "48000", channels: 2, duration: "10" },
  ], format: { duration: "10.005", format_name: "mov,mp4,m4a,3gp,3g2,mj2", bit_rate: "1200000" },
});
const assetRoot = path.resolve("/assets"); const outputRoot = path.resolve("/outputs");
const fakeFs = (existing = new Set([assetRoot, path.join(assetRoot, "movie.mp4"), outputRoot])): MediaFileSystem => ({
  exists: (value) => existing.has(value), realpath: (value) => value,
});
const policy = (existing?: Set<string>) => new MediaPathPolicy(assetRoot, outputRoot, fakeFs(existing));
const runner = (result = { exitCode: 0, stdout: videoJson, stderr: "" }): ProcessRunner => ({ run: vi.fn(async () => result) });
const auth: AuthenticatedGenerationContext = { actorId: "user", ownership: { channelId: "c1", projectId: "p1" }, authenticatedAt: "2026-08-24T00:00:00Z", source: "server-session" };

describe("media probe", () => {
  it("parses a valid fixture deterministically", () => {
    expect(parseFfprobeJson(videoJson)).toMatchObject({ durationMs: 10005, width: 1920, height: 1080, videoCodec: "h264", audioCodec: "aac", sampleRate: 48000, channels: 2, hasVideo: true, hasAudio: true });
  });
  it("parses audio-only assets", () => {
    expect(parseFfprobeJson(JSON.stringify({ streams: [{ codec_type: "audio", codec_name: "flac", sample_rate: "44100", channels: 1, duration: "3" }], format: { format_name: "flac" } }))).toMatchObject({ hasVideo: false, hasAudio: true, durationMs: 3000 });
  });
  it("parses video-only assets", () => {
    expect(parseFfprobeJson(JSON.stringify({ streams: [{ codec_type: "video", codec_name: "vp9", width: 720, height: 1280, avg_frame_rate: "24/1", duration: "2" }], format: { format_name: "webm" } }))).toMatchObject({ hasVideo: true, hasAudio: false, fps: 24 });
  });
  it("rejects corrupt JSON", () => expect(() => parseFfprobeJson("not-json")).toThrowError(MediaPipelineError));
  it("rejects media without streams", () => expect(() => parseFfprobeJson('{"streams":[]}')).toThrowError(MediaPipelineError));
  it("runs ffprobe with an argument array", async () => {
    const process = runner(); await probeMedia("movie.mp4", { pathPolicy: policy(), runner: process });
    expect(process.run).toHaveBeenCalledWith("ffprobe", ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", path.join(assetRoot, "movie.mp4")], expect.any(Object));
  });
  it("normalizes an ffprobe failure", async () => {
    await expect(probeMedia("movie.mp4", { pathPolicy: policy(), runner: runner({ exitCode: 1, stdout: "", stderr: "private path" }) })).rejects.toMatchObject({ code: "INVALID_MEDIA" });
  });
  it("rejects path escape", async () => {
    await expect(probeMedia("../secret.mp4", { pathPolicy: policy(), runner: runner() })).rejects.toMatchObject({ code: "PATH_OUTSIDE_ROOT" });
  });
  it("supports cancellation before process start", async () => {
    const controller = new AbortController(); controller.abort();
    await expect(nodeProcessRunner.run(process.execPath, ["-e", "0"], { timeoutMs: 1000, signal: controller.signal })).rejects.toMatchObject({ code: "PROCESS_CANCELLED" });
  });
  it("enforces process timeout", async () => {
    await expect(nodeProcessRunner.run(process.execPath, ["-e", "setTimeout(()=>{},1000)"], { timeoutMs: 20 })).rejects.toMatchObject({ code: "PROCESS_TIMEOUT" });
  });
});

const transcript = (overrides: Partial<TimedTranscript> = {}): TimedTranscript => ({
  sourceAssetId: "asset-1", channelId: "c1", projectId: "p1", language: "tr", durationMs: 5000,
  segments: [{ id: "s1", startMs: 0, endMs: 1000, text: "Merhaba", words: [{ startMs: 0, endMs: 500, text: "Merhaba", confidence: 0.9 }] },
    { id: "s2", startMs: 1200, endMs: 2000, text: "Dünya" }], ...overrides,
});
describe("timed transcript", () => {
  it("accepts a valid ownership-preserving transcript", () => expect(validateTimedTranscript(transcript())).toMatchObject({ channelId: "c1", projectId: "p1" }));
  it("rejects segment overlap", () => expect(() => validateTimedTranscript(transcript({ segments: [{ id: "a", startMs: 0, endMs: 1000, text: "a" }, { id: "b", startMs: 900, endMs: 1200, text: "b" }] }))).toThrowError(MediaPipelineError));
  it("rejects source duration overflow", () => expect(() => validateTimedTranscript(transcript({ segments: [{ id: "a", startMs: 4900, endMs: 5100, text: "a" }] }))).toThrowError(MediaPipelineError));
  it("rejects invalid word timing", () => expect(() => validateTimedTranscript(transcript({ segments: [{ id: "a", startMs: 0, endMs: 1000, text: "a", words: [{ startMs: 900, endMs: 1100, text: "a" }] }] }))).toThrowError(MediaPipelineError));
});

describe("subtitle utilities", () => {
  const srt = "1\n00:00:00,000 --> 00:00:01,000\n Merhaba   dünya \n\n2\n00:00:01,200 --> 00:00:02,000\nİkinci satır\n";
  it("parses SRT", () => expect(parseSrt(srt)).toHaveLength(2));
  it("serializes SRT", () => expect(serializeSrt(parseSrt(srt))).toContain("00:00:01,200 --> 00:00:02,000"));
  it("rejects malformed SRT", () => expect(() => parseSrt("1\nbad\ntext")).toThrowError(MediaPipelineError));
  it("rejects overlap by default", () => expect(() => normalizeSubtitleCues([{ id: "1", startMs: 0, endMs: 1000, text: "a" }, { id: "2", startMs: 900, endMs: 1400, text: "b" }])).toThrowError(MediaPipelineError));
  it("trims previous cue with explicit policy", () => expect(normalizeSubtitleCues([{ id: "1", startMs: 0, endMs: 1000, text: "a" }, { id: "2", startMs: 900, endMs: 1400, text: "b" }], { overlapPolicy: "trim-previous" })[0]?.endMs).toBe(900));
  it("enforces minimum cue duration", () => expect(() => normalizeSubtitleCues([{ id: "1", startMs: 0, endMs: 100, text: "a" }])).toThrowError(MediaPipelineError));
  it("normalizes whitespace without semantic editing", () => expect(normalizeSubtitleWhitespace("  Bir   metin \n ikinci  satır ")).toBe("Bir metin\nikinci satır"));
  it("chunks captions deterministically", () => expect(chunkCaptionText("bir iki üç dört", 8)).toEqual(["bir iki", "üç dört"]));
});

describe("safe child clip extraction", () => {
  const request = { sourceAssetId: "asset-1", sourcePath: "movie.mp4", sourceDurationMs: 120000, startMs: 10000, endMs: 25000, channelId: "c1", projectId: "p1" };
  it("validates start and end", () => expect(() => validateClipRange(10, 10, 1000)).toThrowError(MediaPipelineError));
  it("validates source bounds", () => expect(() => validateClipRange(900, 1200, 1000)).toThrowError(MediaPipelineError));
  it("uses deterministic output naming", () => expect(deterministicClipId(request)).toBe(deterministicClipId(request)));
  it("protects existing output", async () => {
    const id = deterministicClipId(request); const existing = new Set([assetRoot, path.join(assetRoot, "movie.mp4"), outputRoot, path.join(outputRoot, `clip-${id}.mp4`)]);
    await expect(extractChildClip(request, auth, { pathPolicy: policy(existing), runner: runner() })).rejects.toMatchObject({ code: "OUTPUT_EXISTS" });
  });
  it("extracts within bounds and preserves provenance", async () => {
    const result = await extractChildClip(request, auth, { pathPolicy: policy(), runner: runner({ exitCode: 0, stdout: "", stderr: "" }) });
    expect(result).toMatchObject({ sourceAssetId: "asset-1", channelId: "c1", projectId: "p1", durationMs: 15000, provenance: { kind: "source-clip", startMs: 10000, endMs: 25000 } });
  });
  it("rejects cross-project access before ffmpeg", async () => {
    const process = runner(); await expect(extractChildClip({ ...request, projectId: "other" }, auth, { pathPolicy: policy(), runner: process })).rejects.toMatchObject({ code: "AUTHORIZATION_FAILED" });
    expect(process.run).not.toHaveBeenCalled();
  });
});

describe("aspect primitives", () => {
  it("creates 16:9 dimensions", () => expect(targetDimensions("16:9")).toEqual({ width: 1920, height: 1080 }));
  it("creates 9:16 dimensions", () => expect(targetDimensions("9:16")).toEqual({ width: 1080, height: 1920 }));
  it("creates 1:1 dimensions", () => expect(targetDimensions("1:1")).toEqual({ width: 1920, height: 1920 }));
  it("calculates contain", () => expect(calculateMediaRect(1920, 1080, 1080, 1920, "contain")).toMatchObject({ width: 1080, height: 607.5, x: 0 }));
  it("calculates cover", () => expect(calculateMediaRect(1920, 1080, 1080, 1920, "cover")).toMatchObject({ height: 1920, width: expect.closeTo(3413.333, 2) }));
  it("center-crop uses centered cover math", () => expect(calculateMediaRect(1920, 1080, 1080, 1080, "center-crop")).toMatchObject({ height: 1080, x: -420, y: 0 }));
});

describe("worker and export boundary", () => {
  const request: TranscriptionWorkerRequest = { jobId: "j1", sourceAssetId: "asset-1", channelId: "c1", projectId: "p1", localMediaPath: "/assets/movie.mp4", modelId: "small", modelPath: "/models/small", device: "cpu", wordTimestamps: false, vadEnabled: true, timeoutMs: 1000 };
  it("validates worker request schema", () => expect(validateWorkerRequest(request)).toEqual(request));
  it("validates normalized worker response ownership", () => expect(validateWorkerResponse({ jobId: "j1", status: "completed", transcript: transcript() }, request).status).toBe("completed"));
  it("rejects forged worker ownership", () => expect(() => validateWorkerResponse({ jobId: "j1", status: "completed", transcript: transcript({ projectId: "other" }) }, request)).toThrowError(MediaPipelineError));
  it("keeps process and worker APIs out of the browser entry", async () => {
    const client = await import("./client.js"); expect(client).not.toHaveProperty("probeMedia"); expect(client).not.toHaveProperty("extractChildClip"); expect(client).not.toHaveProperty("validateWorkerRequest");
  });
});
