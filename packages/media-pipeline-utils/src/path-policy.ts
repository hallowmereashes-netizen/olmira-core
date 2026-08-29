import { existsSync, realpathSync } from "node:fs";
import path from "node:path";
import { MediaPipelineError } from "./errors.js";

const WINDOWS_ABSOLUTE = /^[A-Za-z]:[\\/]/u;
const UNC = /^(?:\\\\|\/\/)/u;
const operations = (value: string) => WINDOWS_ABSOLUTE.test(value) ? path.win32 : path;

export const assertInsideRoot = (root: string, candidate: string): string => {
  if (UNC.test(root) || UNC.test(candidate)) throw new MediaPipelineError("PATH_OUTSIDE_ROOT");
  const api = operations(root); const resolvedRoot = api.resolve(root); const resolved = api.resolve(candidate);
  const relative = api.relative(resolvedRoot, resolved);
  if (relative === ".." || relative.startsWith(`..${api.sep}`) || api.isAbsolute(relative)) {
    throw new MediaPipelineError("PATH_OUTSIDE_ROOT");
  }
  return resolved;
};

export interface MediaFileSystem { exists(path: string): boolean; realpath(path: string): string; }
const nodeFs: MediaFileSystem = { exists: existsSync, realpath: realpathSync };

export class MediaPathPolicy {
  private readonly assetRoot: string; private readonly outputRoot: string;
  constructor(assetRoot: string, outputRoot: string, private readonly fs: MediaFileSystem = nodeFs) {
    this.assetRoot = operations(assetRoot).resolve(assetRoot); this.outputRoot = operations(outputRoot).resolve(outputRoot);
  }
  resolveAsset(assetPath: string): string {
    const api = operations(this.assetRoot); const candidate = api.isAbsolute(assetPath) || WINDOWS_ABSOLUTE.test(assetPath) ? assetPath : api.join(this.assetRoot, assetPath);
    const resolved = assertInsideRoot(this.assetRoot, candidate);
    if (!this.fs.exists(resolved)) throw new MediaPipelineError("INVALID_MEDIA");
    assertInsideRoot(this.fs.exists(this.assetRoot) ? this.fs.realpath(this.assetRoot) : this.assetRoot, this.fs.realpath(resolved));
    return resolved;
  }
  resolveOutput(fileName: string, overwrite = false): string {
    const api = operations(this.outputRoot);
    if (!fileName.trim() || fileName !== api.basename(fileName) || fileName.includes("..") || api.isAbsolute(fileName) || UNC.test(fileName)) {
      throw new MediaPipelineError("PATH_OUTSIDE_ROOT");
    }
    const resolved = assertInsideRoot(this.outputRoot, api.join(this.outputRoot, fileName));
    if (!overwrite && this.fs.exists(resolved)) throw new MediaPipelineError("OUTPUT_EXISTS");
    return resolved;
  }
}
