import type { CompositionId } from "./composition.js";

export interface RenderScope {
  readonly workspaceId: string;
  readonly projectId: string;
  readonly channelId: string;
}

export interface RenderOutputSpec {
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly durationInFrames: number;
  readonly codec: string;
  readonly container: string;
  readonly outputFileName: string;
}

export interface ApprovalSnapshot {
  readonly required: boolean;
  readonly approved: boolean;
  readonly approvedAt?: string;
  readonly contentFingerprint?: string;
  readonly currentFingerprint?: string;
  readonly invalidatedAt?: string;
  readonly invalidationReason?: string;
}

export interface RenderAssetReference {
  readonly assetId: string;
  readonly kind: "image" | "video";
  readonly localPath: string;
  readonly mimeType: string;
  readonly durationSeconds?: number;
  readonly width: number;
  readonly height: number;
}

export interface RenderScene {
  readonly sceneId: string;
  readonly order: number;
  readonly startFrame: number;
  readonly durationInFrames: number;
  readonly narrationText: string;
  readonly subtitleText: string;
  readonly selectedAssetIds: readonly string[];
  readonly fit: "contain" | "cover";
  readonly transition: string;
}

export interface VideoRenderRequest {
  readonly schemaVersion: "6A.1";
  readonly requestId: string;
  readonly idempotencyKey: string;
  readonly scope: RenderScope;
  readonly compositionId: CompositionId;
  readonly createdAt: string;
  readonly title: string;
  readonly subtitle: string;
  readonly narration: string;
  readonly scenes: readonly RenderScene[];
  readonly assets: readonly RenderAssetReference[];
  readonly output: RenderOutputSpec;
  readonly approval: ApprovalSnapshot;
  readonly sourceSnapshotHash: string;
}
