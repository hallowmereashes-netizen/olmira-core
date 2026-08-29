import type { NormalizedProviderError, ProviderErrorCode } from "./contracts.js";

const USER_MESSAGES: Record<ProviderErrorCode, string> = {
  NOT_CONFIGURED: "Sağlayıcı bağlantısı henüz yapılandırılmadı.",
  AUTH_FAILED: "Sağlayıcı bağlantısı doğrulanamadı.",
  RATE_LIMITED: "Sağlayıcı şu anda çok yoğun. Daha sonra yeniden deneyin.",
  INVALID_REQUEST: "Üretim isteği geçerli değil.",
  PROVIDER_UNAVAILABLE: "Sağlayıcı şu anda kullanılamıyor.",
  JOB_FAILED: "Üretim işlemi tamamlanamadı.",
  JOB_TIMEOUT: "Üretim işlemi zaman aşımına uğradı.",
  DOWNLOAD_FAILED: "Üretilen medya alınamadı.",
  APPROVAL_REQUIRED: "Bu işlem dış sağlayıcı kredisi tüketebilir ve açık onay gerektirir.",
  CAPABILITY_NOT_SUPPORTED: "Sağlayıcı bu üretim türünü desteklemiyor.",
  INVALID_STATE_TRANSITION: "Üretim işi geçersiz bir durum geçişi içeriyor.",
  PROVIDER_ALREADY_REGISTERED: "Sağlayıcı bu üretim türü için zaten kayıtlı.",
  INVALID_OWNERSHIP: "Üretim işi seçili kanal veya projeye ait değil.",
  PROVIDER_RESPONSE_INVALID: "Sağlayıcı geçersiz bir iş yanıtı döndürdü.",
  IDEMPOTENCY_STORE_REQUIRED: "Ücretli sağlayıcı için kalıcı istek koruması yapılandırılmalıdır.",
  IDEMPOTENCY_IN_PROGRESS: "Aynı üretim isteği zaten işleniyor.",
  APPROVAL_INVALID: "Üretim onayı bu istekle eşleşmiyor.",
  OPERATION_CANCELLED: "Üretim işlemi iptal edildi.",
  AUTH_CONTEXT_REQUIRED: "Bu üretim işlemi doğrulanmış sunucu oturumu gerektirir.",
  AUTHORIZATION_FAILED: "Bu kanal veya proje için işlem yetkiniz yok.",
  ASSET_URL_BLOCKED: "Sağlayıcı medya adresi güvenlik politikası tarafından engellendi.",
  ASSET_TOO_LARGE: "Sağlayıcı medyası izin verilen boyutu aşıyor.",
  ASSET_MIME_MISMATCH: "Sağlayıcı medyasının dosya türü beklenen türle eşleşmiyor.",
};

export class ProviderError extends Error {
  readonly code: ProviderErrorCode;
  readonly retryable: boolean;

  constructor(code: ProviderErrorCode, options?: { retryable?: boolean; cause?: unknown }) {
    super(USER_MESSAGES[code], { cause: options?.cause });
    this.name = "ProviderError";
    this.code = code;
    this.retryable = options?.retryable ?? false;
  }

  toNormalized(): NormalizedProviderError {
    return { code: this.code, message: this.message, retryable: this.retryable };
  }
}

export const normalizeProviderError = (error: unknown): NormalizedProviderError => {
  if (error instanceof ProviderError) return error.toNormalized();
  return new ProviderError("JOB_FAILED", { cause: error }).toNormalized();
};
