import { describe, expect, it } from "vitest";
import {
  asCompositionId,
  validateApprovalSnapshot,
  validateOutputSpec,
  validateRenderScope,
  validateVideoRenderRequest,
  type VideoRenderRequest,
} from "./index.js";

function validRequest(): VideoRenderRequest {
  return {
    schemaVersion: "6A.1",
    requestId: "render-1",
    idempotencyKey: "render:1",
    scope: { workspaceId: "w1", projectId: "p1", channelId: "c1" },
    compositionId: asCompositionId("Foundation"),
    createdAt: "2026-07-30T10:00:00.000Z",
    title: "Başlık",
    subtitle: "Alt başlık",
    narration: "Anlatım",
    scenes: [
      {
        sceneId: "s1",
        order: 0,
        startFrame: 0,
        durationInFrames: 90,
        narrationText: "Anlatım",
        subtitleText: "Altyazı",
        selectedAssetIds: ["a1"],
        fit: "cover",
        transition: "cut",
      },
    ],
    assets: [
      {
        assetId: "a1",
        kind: "image",
        localPath: "scene.png",
        mimeType: "image/png",
        width: 1920,
        height: 1080,
      },
    ],
    output: {
      width: 1920,
      height: 1080,
      fps: 30,
      durationInFrames: 90,
      codec: "h264",
      container: "mp4",
      outputFileName: "video.mp4",
    },
    approval: {
      required: true,
      approved: true,
      approvedAt: "2026-07-30T09:00:00.000Z",
      contentFingerprint: "fp-1",
      currentFingerprint: "fp-1",
    },
    sourceSnapshotHash: "snapshot-1",
  };
}

describe("video render contracts", () => {
  it("geçerli request kabul eder", () => {
    expect(validateVideoRenderRequest(validRequest())).toEqual({
      valid: true,
      errors: [],
    });
  });

  it("boş scope alanlarını reddeder", () => {
    expect(
      validateRenderScope({ workspaceId: "", projectId: " ", channelId: "" })
        .valid,
    ).toBe(false);
  });

  it("geçersiz output ölçülerini reddeder", () => {
    expect(
      validateOutputSpec({ ...validRequest().output, width: 0, fps: 1.5 }).valid,
    ).toBe(false);
  });

  it("path traversal output adını reddeder", () => {
    expect(
      validateOutputSpec({
        ...validRequest().output,
        outputFileName: "../video.mp4",
      }).valid,
    ).toBe(false);
  });

  it("request içinde olmayan asset referansını reddeder", () => {
    const request = validRequest();
    const value = {
      ...request,
      scenes: [{ ...request.scenes[0]!, selectedAssetIds: ["missing"] }],
    };
    expect(validateVideoRenderRequest(value).errors.join(" ")).toContain(
      "bulunmayan asset",
    );
  });

  it("tekrar eden sahne sırasını reddeder", () => {
    const request = validRequest();
    const value = {
      ...request,
      scenes: [
        request.scenes[0]!,
        { ...request.scenes[0]!, sceneId: "s2", order: 0 },
      ],
    };
    expect(validateVideoRenderRequest(value).errors.join(" ")).toContain(
      "Tekrarlanan sahne sırası",
    );
  });

  it("zorunlu fakat verilmemiş approval'ı reddeder", () => {
    expect(
      validateApprovalSnapshot({ required: true, approved: false }).valid,
    ).toBe(false);
  });

  it("fingerprint uyuşmazlığını reddeder", () => {
    expect(
      validateApprovalSnapshot({
        required: true,
        approved: true,
        approvedAt: "2026-07-30T09:00:00.000Z",
        contentFingerprint: "old",
        currentFingerprint: "new",
      }).valid,
    ).toBe(false);
  });

  it("invalidated approval'ı reddeder", () => {
    expect(
      validateApprovalSnapshot({
        required: true,
        approved: true,
        approvedAt: "2026-07-30T09:00:00.000Z",
        contentFingerprint: "fp",
        currentFingerprint: "fp",
        invalidatedAt: "2026-07-30T09:30:00.000Z",
      }).valid,
    ).toBe(false);
  });

  it("geçerli approval'ı kabul eder", () => {
    expect(validateApprovalSnapshot(validRequest().approval).valid).toBe(true);
  });
});
