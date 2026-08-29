export type AspectRatio = "16:9" | "9:16" | "1:1";
export type FitPolicy = "contain" | "cover" | "center-crop";
export interface MediaRect { x: number; y: number; width: number; height: number; scale: number; }
const RATIOS: Record<AspectRatio, readonly [number, number]> = { "16:9": [16, 9], "9:16": [9, 16], "1:1": [1, 1] };

export const targetDimensions = (aspect: AspectRatio, longEdge = 1920): { width: number; height: number } => {
  const [w, h] = RATIOS[aspect];
  return w >= h ? { width: longEdge, height: Math.round(longEdge * h / w) } :
    { width: Math.round(longEdge * w / h), height: longEdge };
};

export const calculateMediaRect = (
  sourceWidth: number, sourceHeight: number, targetWidth: number, targetHeight: number, policy: FitPolicy,
): MediaRect => {
  if ([sourceWidth, sourceHeight, targetWidth, targetHeight].some((value) => !Number.isFinite(value) || value <= 0)) {
    throw new RangeError("Dimensions must be positive.");
  }
  const contain = Math.min(targetWidth / sourceWidth, targetHeight / sourceHeight);
  const cover = Math.max(targetWidth / sourceWidth, targetHeight / sourceHeight);
  const scale = policy === "contain" ? contain : cover;
  const width = sourceWidth * scale; const height = sourceHeight * scale;
  return { x: (targetWidth - width) / 2, y: (targetHeight - height) / 2, width, height, scale };
};
