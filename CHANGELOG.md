# Changelog

All notable changes to Zoedit Studio are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this
project adheres to [Semantic Versioning](https://semver.org/).

## [1.4.0] - 2026-12-23

### Added

- **REST API (`/api/v1`)** mounted on the existing dashboard server:
  - `GET /api/v1/health` (uptime, queue counts, active renders, disk/memory readiness; always open)
  - `POST /api/v1/jobs` (queue a `generate` or `render` job, returns `{ jobId, status: "queued" }`)
  - `GET /api/v1/jobs/:id` (status, progress, step, ETA, compact logs, output URL/path)
  - `POST /api/v1/jobs/:id/cancel` (graceful cancellation of queued or running jobs)
  - `GET /api/v1/jobs/:id/output` (stream/download the rendered video, range-capable)
  - `GET /api/v1/projects`, `GET /api/v1/assets`
- **MCP server** built on the official `@modelcontextprotocol/sdk` with the tools
  `create_video`, `get_job_status`, `cancel_job`, `list_projects`, `list_assets`, and
  `render_project`, served over:
  - Streamable HTTP (`POST /mcp`)
  - legacy HTTP+SSE (`GET /mcp/sse`, `POST /mcp/messages`)
  - a stdio bridge (`bin/zoedit-mcp.mjs`, `npm run mcp`) for Cline, Claude Desktop, Cursor, OpenCode
- **Persistent async job queue** (`dashboard/api/jobQueue.ts`) storing state in
  `DATA_DIR/jobs.json` with atomic writes, `MAX_CONCURRENT_RENDERS` (default `1`),
  `MAX_QUEUED_JOBS`, restart recovery, and capped log summaries.
- **Optional bearer-token auth** (`API_KEY`) protecting `/api/v1/*` (except health) and all
  MCP routes, with CORS headers for machine clients.
- **Deployment files**: `deploy/zoedit-api.service` (systemd, `Restart=always`, graceful stop),
  `Dockerfile`, `.dockerignore`, `docker-compose.yml`.
- **Documentation**: `docs/API_AND_MCP.md` (curl examples, MCP client configs, systemd,
  Docker, Nginx/Cloudflare, troubleshooting), README REST API & MCP section, new `.env`
  variables documented in both `.env.example` files.
- **Smoke test**: `scripts/smoke-api.mjs` (`npm run test:api`) covering health, job
  create/read/cancel, projects/assets listings, and MCP tool listing.
- Added MCP/bearer dependencies to the dashboard package (`@modelcontextprotocol/sdk`, `zod`).

### Changed

- Extracted shared `buildExportJob`, `buildRenderJob`, `prepareRenderJobForRender`,
  `runExportJobPipeline`, and `runRenderJobPipeline` from `dashboard/server.ts` so the
  dashboard SSE endpoints and the API/MCP queue execute the identical pipeline code.
- `shutdownDashboard` now stops the API queue and persists state before killing
  Remotion/ffmpeg child processes.
- Host/Origin middleware bypasses the API surface (`/api/v1`, `/mcp`) while keeping the
  dashboard's host allowlist and CSRF protections unchanged.
- Optional API-only mode via `ZOEDIT_DASHBOARD=0` and MCP toggle `ZOEDIT_MCP=0`.
- Generated scene motion/asset anchoring refined (`transformOrigin` and parallax layer offsets).
- Bumped root package, dashboard package, lockfiles, metadata, UI version badge, and docs to `1.4.0`.

### Fixed

- Cancelling a queued API job while a render is active no longer affects the running job.
- Queued jobs interrupted by a restart are reported as `failed` with a clear reason instead
  of hanging in `running`.

### Verification

- `npm run lint` and `npm --prefix dashboard run lint` — zero errors.
- `npm run build` (Remotion bundle) and `npm --prefix dashboard run build` (Vite) — success.
- `npm run test:api` — 17/17 smoke checks.
- End-to-end REST render through the queue completed and streamed the MP4 output.

## [1.3.3] - 2026-01-01

### Added

- Modular scene-generation modules under `dashboard/generation/` (`layoutRules.ts`,
  `colorRules.ts`, `sfxRules.ts`, `motionDirection.ts`, `installedLibraries.ts`).
- TypeScript AST-based clamp sanitizer in `dashboard/sceneSanitizer.ts`.
- Smart WCAG contrast derivation (`src/utils/wcagPalette.ts`).
- Aspect-ratio-aware split layouts and true centering rules.
- Offline multi-layer vector map datasets (`public/map-datasets/`).
- Frame-synced SFX scanning.

### Changed

- Bumped packages, metadata, UI badge, and docs to `1.3.3`.

## [1.3.2]

### Added

- Self-healing scene generation with one automatic LLM retry.
- Cumulative fallback alerts and amber timeline badges.
- Direct clip-to-quick-prompt targeting for `Scene{N}`.
- Two-step inline cancel-export confirmation.

### Changed

- Hardened offline/Remotion sanitizer rules and validated `interpolate()` ranges.

## [1.3.1]

### Added

- Restored rich custom scene generation, asset injection, and creative direction.
- Empty-script voiceover confirmation modal and topic-driven prompt generator.

## [1.3.0]

### Added

- Edge TTS (free, zero-key) and Piper TTS (offline) alongside ElevenLabs with unified
  voice catalog, filters, live preview, and word-level captions.
- Secure image/logo uploads with roles, notes, and sanitized SVG support.
- Zero-scroll desktop NLE workspace with persisted local preferences.
- Full-library smart SFX with in-app volume tester.

### Changed

- Hardened security: `127.0.0.1` binding, `0700/0600` permissions, SVG/MIME validation,
  path-traversal guards, sandboxed scene imports.
- Refreshed bilingual in-app guide for `1.3.0`.

## [1.2.0]

### Added

- Zero-scroll desktop NLE layout with resizable panes.
- Full local workspace persistence with legacy-storage migration.
- Full-library context-aware SFX with volume test.
- Dark Remotion Studio loading and launcher overlay.

## [1.0.0]

### Added

- Initial public release: prompt-to-Remotion scene generation, ElevenLabs voiceover,
  simple dashboard, and single visual workflow.
