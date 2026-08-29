# Provider Connectors

OLMIRA çekirdeği için servis bağımsız generation contract, registry, approval gate,
idempotency coordinator ve Asset Library aktarım sınırı sağlar.

`HiggsfieldProvider` ve `ElevenLabsProvider` yalnız server/worker ortamında kurulmalıdır.
Tarayıcı bundle'ı bu adapter'ları veya secret değerlerini almamalıdır. İskeletler doğrulanmış
endpoint sözleşmesi eklenene kadar ağ isteği yapmaz ve gerçek üretim başlatmaz.

Server ortam değişkenleri:

- `HIGGSFIELD_API_KEY`
- `ELEVENLABS_API_KEY`

Gerçek, ücretli provider çağrıları yalnız `./server` entrypoint'i üzerinden kurulabilir.
Coordinator; kalıcı/atomik `IdempotencyStore`, request fingerprint'ine bağlı server onayı
ve `AuthenticatedGenerationContext` olmadan fail-closed davranır. Process-local store yalnız
mock/dev akışları içindir.

Retry/backoff ve timeout politikaları merkezi ve enjekte edilebilirdir. Provider output'u
Asset Library'ye alınmadan önce `downloadProviderAsset` ile HTTPS, SSRF, redirect, boyut,
MIME ve opsiyonel magic-byte doğrulamasından geçmelidir.

Bu paket bir oturum sistemi veya kalıcı veritabanı adapter'ı sağlamaz; bu iki production
entegrasyonu uygulamanın server katmanı tarafından verilmelidir. Higgsfield ve ElevenLabs
adapter'ları hâlâ ağ çağrısı yapmayan iskeletlerdir; gerçek ücretli üretim devre dışıdır.
