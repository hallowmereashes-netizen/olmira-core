# Architecture

OLMIRA Core uses a TypeScript workspace with explicit client/server export boundaries.

1. Client-safe contracts describe ownership, jobs, media candidates, transcripts, render requests, and normalized results.
2. Server-only modules own secrets, provider adapters, authorization, process execution, remote downloads, retries, timeouts, and filesystem policies.
3. Provider-specific payloads are normalized at adapter boundaries.
4. Remote media remains untrusted until it passes HTTPS, SSRF, redirect, MIME, size, timeout, and optional magic-byte validation.
5. Project and channel ownership travels with every generation, stock-media, and media-pipeline artifact.

The repository deliberately contains no application UI, hosted control plane, persistent database adapter, production authentication, commercial account controls, or managed publishing.
