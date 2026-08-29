# OLMIRA Core

OLMIRA Core is an early-stage, local-first toolkit for building secure media-production systems. Version 0.1 is a release candidate containing reusable TypeScript contracts and server-side foundations extracted from the private OLMIRA product repository without its product data, hosted services, or private workflows.

> Project status: experimental. The APIs may change, and this repository is not production-ready.

## What it currently provides

- provider-neutral generation contracts, approval fingerprints, idempotency, authorization, retry, timeout, redaction, and secure remote-download policies;
- normalized Pexels, Pixabay, and Coverr stock-media contracts and deterministic ordered search terms;
- safe media probe and clip-extraction boundaries, timed-transcript contracts, SRT utilities, and deterministic crop math;
- generic render request/result contracts;
- normalized YouTube channel/video ingestion contracts with quota-aware server adapter boundaries.

## What it does not provide

- no hosted OLMIRA service, commercial orchestration, account management, publishing, proprietary scoring, or managed collectors;
- no private channel brands, user projects, media, prompts, or brand assets;
- no real Higgsfield or ElevenLabs generation endpoints or API keys;
- no production database, authentication system, UI, or deployment;
- no claim of production readiness.

## Quick start

Requirements: Node.js 22+ and pnpm 11.9.0.

```sh
corepack enable
pnpm install --frozen-lockfile
pnpm lint
pnpm type-check
pnpm test
pnpm build
```

## Package map

- `@olmira/core-provider-connectors`: client-safe contracts plus server-only security and adapter boundaries.
- `@olmira/core-stock-media`: normalized stock-media search and secure ingestion handoff.
- `@olmira/core-media-pipeline`: media probe, transcript, subtitle, clip, and crop utilities.
- `@olmira/core-video-render-contracts`: generic render job/request/result contracts.
- `@olmira/core-youtube`: normalized YouTube intelligence ingestion contracts and server adapter.

The default package exports are browser-safe. Filesystem, process, credentials, and provider adapters are exposed only through explicit `./server` entry points.

## Architecture

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/PUBLIC_PRIVATE_BOUNDARY.md](docs/PUBLIC_PRIVATE_BOUNDARY.md).

## Contributing and security

Read [CONTRIBUTING.md](CONTRIBUTING.md), [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md), and [SECURITY.md](SECURITY.md) before opening a change or vulnerability report.

## License

Apache License 2.0. See [LICENSE](LICENSE). Dependency and provenance notes are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
