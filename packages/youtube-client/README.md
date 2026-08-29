# YouTube intelligence ingestion

This package defines the OLMIRA YouTube intelligence ingestion boundary. The public
entry contains normalized, ownership-aware contracts and deterministic format
normalization. Server-only entries contain quota, cache, retry, cancellation,
and Google YouTube Data API transport code.

## Runtime policy

- The official YouTube Data API is the production source.
- `YOUTUBE_API_KEY` is read only by the server-only Google adapter.
- The client entry never exports the Google adapter or a secret path.
- The quota contract reserves before dispatch and fails closed when the daily
  budget cannot cover the operation.
- Quota estimates use the documented Data API costs: `search.list` costs 100
  units; `channels.list`, `playlistItems.list`, and `videos.list` cost 1 unit.
- ETags and resumable playlist cursors are exposed for a persistent cache and
  scheduler implementation. The included in-memory stores are development and
  test implementations only.
- Local Innertube/yt-dlp sources are reserved extension identifiers. They are
  not enabled production fallbacks and cannot silently replace the official
  API.

This foundation does not implement historical snapshot persistence, scheduled
watchlists, proprietary scoring, alerts, or downstream product synthesis.
Those layers consume the normalized records in later Radar changes.
