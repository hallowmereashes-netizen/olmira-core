export type MediaPipelineErrorCode =
  | "INVALID_MEDIA" | "PROBE_FAILED" | "PROCESS_TIMEOUT" | "PROCESS_CANCELLED"
  | "PATH_OUTSIDE_ROOT" | "OUTPUT_EXISTS" | "INVALID_TIME_RANGE"
  | "INVALID_TRANSCRIPT" | "INVALID_SUBTITLE" | "AUTHORIZATION_FAILED"
  | "WORKER_INVALID_RESPONSE" | "MODEL_NOT_AVAILABLE";

const MESSAGES: Record<MediaPipelineErrorCode, string> = {
  INVALID_MEDIA: "Medya dosyası geçerli değil.", PROBE_FAILED: "Medya bilgileri okunamadı.",
  PROCESS_TIMEOUT: "Medya işlemi zaman aşımına uğradı.", PROCESS_CANCELLED: "Medya işlemi iptal edildi.",
  PATH_OUTSIDE_ROOT: "Dosya yolu izin verilen çalışma alanının dışında.", OUTPUT_EXISTS: "Çıktı zaten mevcut.",
  INVALID_TIME_RANGE: "Başlangıç ve bitiş zamanı geçerli değil.", INVALID_TRANSCRIPT: "Zamanlı transkript geçerli değil.",
  INVALID_SUBTITLE: "Altyazı dosyası geçerli değil.", AUTHORIZATION_FAILED: "Bu medya başka bir projeye ait.",
  WORKER_INVALID_RESPONSE: "Transkripsiyon worker yanıtı geçerli değil.", MODEL_NOT_AVAILABLE: "Yerel transkripsiyon modeli kullanılamıyor.",
};

export class MediaPipelineError extends Error {
  constructor(readonly code: MediaPipelineErrorCode) { super(MESSAGES[code]); this.name = "MediaPipelineError"; }
}
