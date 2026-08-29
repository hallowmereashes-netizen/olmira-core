import { ProviderError } from "./errors.js";

export interface AssetDownloadPolicy {
  maxBytes: number;
  timeoutMs: number;
  maxRedirects: number;
  allowedMimeTypes: readonly string[];
}

export interface AssetHostResolver {
  resolve(hostname: string): Promise<readonly string[]>;
}

export interface AssetMagicValidator {
  validate(bytes: Uint8Array, mimeType: string): Promise<boolean>;
}

export interface AssetFetchResponse {
  status: number;
  headers: Readonly<Record<string, string | undefined>>;
  bytes(): Promise<Uint8Array>;
}

export type AssetFetch = (
  url: string,
  options: { signal: AbortSignal; redirect: "manual" },
) => Promise<AssetFetchResponse>;

export interface SecureAssetDownload {
  bytes: Uint8Array;
  mimeType: string;
  sourceUrl: string;
  sourceExpiresAt?: string;
}

export interface RemoteAssetReference {
  sourceReference: string;
  mimeType: string;
  sourceExpiresAt?: string;
}

const parseIpv4 = (address: string): number[] | undefined => {
  const parts = address.split(".").map(Number);
  return parts.length === 4 && parts.every((part) => Number.isInteger(part) && part >= 0 && part <= 255)
    ? parts
    : undefined;
};

export const isBlockedNetworkAddress = (address: string): boolean => {
  const ipv4 = parseIpv4(address);
  if (ipv4) {
    const a = ipv4[0]!;
    const b = ipv4[1]!;
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224;
  }
  const normalized = address.toLowerCase().replace(/^\[|\]$/g, "");
  return normalized === "::1" || normalized === "::" || normalized.startsWith("fe80:") ||
    normalized.startsWith("fc") || normalized.startsWith("fd");
};

const assertSafeUrl = async (rawUrl: string, resolver: AssetHostResolver): Promise<URL> => {
  let url: URL;
  try { url = new URL(rawUrl); } catch { throw new ProviderError("ASSET_URL_BLOCKED"); }
  if (url.protocol !== "https:" || url.username || url.password) throw new ProviderError("ASSET_URL_BLOCKED");
  const hostname = url.hostname.toLowerCase();
  if (hostname === "localhost" || hostname.endsWith(".localhost") || hostname.endsWith(".local")) {
    throw new ProviderError("ASSET_URL_BLOCKED");
  }
  const addresses = parseIpv4(hostname) || hostname.includes(":") ? [hostname] : await resolver.resolve(hostname);
  if (addresses.length === 0 || addresses.some(isBlockedNetworkAddress)) {
    throw new ProviderError("ASSET_URL_BLOCKED");
  }
  return url;
};

export const downloadProviderAsset = async (
  result: RemoteAssetReference,
  dependencies: {
    policy: AssetDownloadPolicy;
    resolver: AssetHostResolver;
    fetch: AssetFetch;
    magicValidator?: AssetMagicValidator;
  },
): Promise<SecureAssetDownload> => {
  let current = await assertSafeUrl(result.sourceReference, dependencies.resolver);
  for (let redirects = 0; redirects <= dependencies.policy.maxRedirects; redirects += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), dependencies.policy.timeoutMs);
    let response: AssetFetchResponse;
    try {
      response = await dependencies.fetch(current.href, { signal: controller.signal, redirect: "manual" });
    } catch {
      throw new ProviderError("DOWNLOAD_FAILED");
    } finally {
      clearTimeout(timer);
    }
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.location;
      if (!location || redirects === dependencies.policy.maxRedirects) {
        throw new ProviderError("ASSET_URL_BLOCKED");
      }
      current = await assertSafeUrl(new URL(location, current).href, dependencies.resolver);
      continue;
    }
    const declaredLength = Number(response.headers["content-length"] ?? 0);
    if (declaredLength > dependencies.policy.maxBytes) throw new ProviderError("ASSET_TOO_LARGE");
    const mimeType = (response.headers["content-type"] ?? "").split(";")[0]!.trim().toLowerCase();
    if (!dependencies.policy.allowedMimeTypes.includes(mimeType) || mimeType !== result.mimeType.toLowerCase()) {
      throw new ProviderError("ASSET_MIME_MISMATCH");
    }
    const bytes = await response.bytes();
    if (bytes.byteLength > dependencies.policy.maxBytes) throw new ProviderError("ASSET_TOO_LARGE");
    if (dependencies.magicValidator && !await dependencies.magicValidator.validate(bytes, mimeType)) {
      throw new ProviderError("ASSET_MIME_MISMATCH");
    }
    return { bytes, mimeType, sourceUrl: current.href, sourceExpiresAt: result.sourceExpiresAt };
  }
  throw new ProviderError("ASSET_URL_BLOCKED");
};
