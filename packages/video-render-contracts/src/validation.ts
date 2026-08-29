import type {
  ApprovalSnapshot,
  RenderOutputSpec,
  RenderScope,
  VideoRenderRequest,
} from "./render-request.js";

export interface ValidationResult {
  readonly valid: boolean;
  readonly errors: readonly string[];
}

const SAFE_FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/u;
const ABSOLUTE_OR_TRAVERSAL = /(?:^[A-Za-z]:[\\/]|^[/\\]|(?:^|[\\/])\.\.(?:[\\/]|$)|\0)/u;

function result(errors: string[]): ValidationResult {
  return { valid: errors.length === 0, errors };
}

function nonEmpty(value: unknown, label: string, errors: string[]): void {
  if (typeof value !== "string" || !value.trim()) errors.push(`${label} boş olamaz.`);
}

function positiveInteger(value: unknown, label: string, errors: string[]): void {
  if (!Number.isInteger(value) || Number(value) <= 0) {
    errors.push(`${label} pozitif tam sayı olmalıdır.`);
  }
}

function nonNegativeInteger(value: unknown, label: string, errors: string[]): void {
  if (!Number.isInteger(value) || Number(value) < 0) {
    errors.push(`${label} negatif olmayan tam sayı olmalıdır.`);
  }
}

export function validateRenderScope(value: RenderScope): ValidationResult {
  const errors: string[] = [];
  nonEmpty(value.workspaceId, "workspaceId", errors);
  nonEmpty(value.projectId, "projectId", errors);
  nonEmpty(value.channelId, "channelId", errors);
  return result(errors);
}

export function validateOutputSpec(value: RenderOutputSpec): ValidationResult {
  const errors: string[] = [];
  positiveInteger(value.width, "width", errors);
  positiveInteger(value.height, "height", errors);
  positiveInteger(value.fps, "fps", errors);
  positiveInteger(value.durationInFrames, "durationInFrames", errors);
  nonEmpty(value.codec, "codec", errors);
  nonEmpty(value.container, "container", errors);
  nonEmpty(value.outputFileName, "outputFileName", errors);
  if (
    ABSOLUTE_OR_TRAVERSAL.test(value.outputFileName) ||
    !SAFE_FILE_NAME.test(value.outputFileName)
  ) {
    errors.push("outputFileName yalnız güvenli bir dosya adı olmalıdır.");
  }
  return result(errors);
}

export function validateApprovalSnapshot(value: ApprovalSnapshot): ValidationResult {
  const errors: string[] = [];
  if (value.invalidatedAt && value.approved) {
    errors.push("Geçersiz kılınmış onay approved olamaz.");
  }
  if (value.invalidationReason && !value.invalidatedAt) {
    errors.push("Onay geçersizlik nedeni invalidatedAt olmadan verilemez.");
  }
  if (value.approved && !value.approvedAt) {
    errors.push("Onaylanmış snapshot approvedAt taşımalıdır.");
  }
  if (value.approved) {
    nonEmpty(value.contentFingerprint, "contentFingerprint", errors);
    nonEmpty(value.currentFingerprint, "currentFingerprint", errors);
    if (
      value.contentFingerprint &&
      value.currentFingerprint &&
      value.contentFingerprint !== value.currentFingerprint
    ) {
      errors.push("Approval fingerprint güncel değil.");
    }
  }
  if (value.required && !value.approved) {
    errors.push("Zorunlu insan onayı verilmemiş.");
  }
  if (value.required && value.invalidatedAt) {
    errors.push("Zorunlu insan onayı geçersiz kılınmış.");
  }
  return result(errors);
}

export function validateVideoRenderRequest(value: VideoRenderRequest): ValidationResult {
  const errors: string[] = [];
  if (value.schemaVersion !== "6A.1") errors.push("schemaVersion desteklenmiyor.");
  nonEmpty(value.requestId, "requestId", errors);
  nonEmpty(value.idempotencyKey, "idempotencyKey", errors);
  nonEmpty(value.compositionId, "compositionId", errors);
  nonEmpty(value.createdAt, "createdAt", errors);
  nonEmpty(value.sourceSnapshotHash, "sourceSnapshotHash", errors);
  errors.push(...validateRenderScope(value.scope).errors);
  errors.push(...validateOutputSpec(value.output).errors);
  errors.push(...validateApprovalSnapshot(value.approval).errors);

  const assetIds = new Set<string>();
  for (const asset of value.assets) {
    nonEmpty(asset.assetId, "assetId", errors);
    nonEmpty(asset.localPath, "asset localPath", errors);
    nonEmpty(asset.mimeType, "asset mimeType", errors);
    positiveInteger(asset.width, "asset width", errors);
    positiveInteger(asset.height, "asset height", errors);
    if (asset.durationSeconds !== undefined && asset.durationSeconds < 0) {
      errors.push("asset durationSeconds negatif olamaz.");
    }
    if (assetIds.has(asset.assetId)) errors.push(`Tekrarlanan assetId: ${asset.assetId}`);
    assetIds.add(asset.assetId);
  }

  let previousOrder = -1;
  const orders = new Set<number>();
  for (const scene of value.scenes) {
    nonEmpty(scene.sceneId, "sceneId", errors);
    nonNegativeInteger(scene.order, "scene order", errors);
    nonNegativeInteger(scene.startFrame, "scene startFrame", errors);
    nonNegativeInteger(scene.durationInFrames, "scene durationInFrames", errors);
    if (orders.has(scene.order)) errors.push(`Tekrarlanan sahne sırası: ${scene.order}`);
    if (scene.order <= previousOrder) errors.push("Sahne sıraları benzersiz ve artan olmalıdır.");
    orders.add(scene.order);
    previousOrder = scene.order;
    for (const assetId of scene.selectedAssetIds) {
      if (!assetIds.has(assetId)) {
        errors.push(`Sahne request içinde bulunmayan asset'i seçiyor: ${assetId}`);
      }
    }
  }
  return result(errors);
}

export function assertVideoRenderRequest(value: VideoRenderRequest): void {
  const validation = validateVideoRenderRequest(value);
  if (!validation.valid) {
    throw new Error(`VideoRenderRequest geçersiz: ${validation.errors.join(" ")}`);
  }
}
