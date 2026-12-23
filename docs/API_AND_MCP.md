# Zoedit Studio REST API & MCP Server

Zoedit Studio can run as a headless, long-running service that exposes the **same**
scene-generation and Remotion rendering pipeline the dashboard uses:

- **REST API** under `/api/v1` (JSON, bearer-token protected when `API_KEY` is set)
- **MCP server** (Model Context Protocol) with dual transport:
  - **Streamable HTTP** at `POST /mcp`
  - **Legacy HTTP+SSE** at `GET /mcp/sse` + `POST /mcp/messages`
  - **stdio** bridge for local AI clients: `npm run mcp` / `bin/zoedit-mcp.mjs`

Everything runs inside the existing server (`dashboard/server.ts`). The CLI
(`zoedit-studio`), the dashboard UI and the legacy `/api/*` routes keep working
exactly as before; `/api/v1` and `/mcp` are mounted next to them.

---

## 1. How it works

```
                 ┌──────────────────────────── dashboard/server.ts ───────────────────────────┐
  Dashboard UI → │  /api/export/start ─┐                                                      │
  (browser)      │  /api/render/start ─┼─▶ buildExportJob / buildRenderJob (shared builders)   │
                 │                     │        │                                               │
  REST /api/v1 → │  StudioApiService ──┤        ├─▶ runExportJobPipeline / runRenderJobPipeline │
  MCP /mcp     → │  (persistent queue) ┘        │        (shared pipelines, Remotion + ffmpeg)   │
  stdio bridge → │  jobs.json in DATA_DIR       │                                               │
                 └──────────────────────────────┴───────────────────────────────────────────────┘
```

- `dashboard/api/` contains the API/MCP layer:
  - `config.ts` – env configuration (`DATA_DIR`, `API_KEY`, `MAX_CONCURRENT_RENDERS`, `LOG_LEVEL`, …)
  - `jobQueue.ts` – persistent async job queue (JSON in `DATA_DIR/jobs.json`, atomic writes, concurrency limit)
  - `service.ts` – queue orchestration + health/projects/assets facing the core
  - `routes.ts` – `/api/v1` Express routes + bearer auth middleware
  - `mcpTools.ts` – the MCP tool definitions (shared by HTTP and stdio transports)
  - `mcpHttp.ts` – mounted Streamable HTTP + legacy SSE transports
  - `mcpStdio.ts` – stdio MCP server (HTTP client to the running server)
- `dashboard/server.ts` exposes the existing internals through a `studioCore` object
  and reuses `buildExportJob`, `buildRenderJob`, `prepareRenderJobForRender`,
  `runExportJobPipeline` and `runRenderJobPipeline` for both the dashboard SSE
  endpoints and the API queue. **No pipeline logic is duplicated.**

### Job queue behavior

- Video generation and Remotion renders are slow and CPU/RAM heavy. Every API/MCP job
  goes through the queue and is executed one at a time by default (`MAX_CONCURRENT_RENDERS=1`).
- Extra requests are queued cleanly instead of crashing or racing.
- Queue state is written to `DATA_DIR/jobs.json` (`DATA_DIR` defaults to `./out/api-data`).
- After a restart, jobs that were still `queued` are picked up again; jobs that were
  `running` when the process died are marked `failed` (their child processes are gone).
- The pipeline itself still takes a single-slot render lock shared with the dashboard
  **Export** button: queued API jobs wait for an active dashboard export and vice-versa.
- Setting `MAX_CONCURRENT_RENDERS=0` pauses processing (jobs stay `queued`); this is
  useful for tests or maintenance.

---

## 2. Configuration (`.env`)

Copy `.env.example` to `.env` and adjust:

| Variable | Default | Description |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | Bind address. Keep loopback behind Nginx, or `0.0.0.0` in Docker. |
| `PORT` | `4789` | HTTP port for dashboard + `/api/v1` + `/mcp`. |
| `DATA_DIR` | `./out/api-data` | Directory for `jobs.json` (queue state). |
| `API_KEY` | *(empty)* | When set, all `/api/v1/*` routes except `/api/v1/health` and all `/mcp*` routes require `Authorization: Bearer <API_KEY>`. |
| `MAX_CONCURRENT_RENDERS` | `1` | Simultaneous generation/render jobs (`0` pauses the queue, max `8`). |
| `MAX_QUEUED_JOBS` | `100` | Max queued (waiting) jobs before `POST /api/v1/jobs` returns `429`. |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn`, `error` for the API/MCP logger. |
| `ZOEDIT_DASHBOARD` | `1` | `0` serves only the API + MCP (skips the dashboard UI/Vite dev server). |
| `ZOEDIT_MCP` | `1` | `0` disables the MCP endpoints. |
| `ZOEDIT_API_URL` | `http://127.0.0.1:$PORT` | Target used by the stdio MCP bridge. |

Existing variables (`GEMINI_API_KEY`, `OPENROUTER_API_KEY`, `DEEPSEEK_API_KEY`,
`KIEAI_API_KEY`, `ELEVENLABS_API_KEY`, …) are still used by the pipeline.

---

## 3. REST API (`/api/v1`)

Auth: when `API_KEY` is set, send `Authorization: Bearer <API_KEY>` (or `x-api-key`).
`GET /api/v1/health` is always open for monitoring.

### `GET /api/v1/health`

Uptime, queue length, active renders, disk and memory readiness.

```bash
curl -s http://127.0.0.1:4789/api/v1/health
```

```json
{
  "ok": true,
  "app": "zoedit-studio",
  "version": "1.4.0",
  "uptimeSec": 42,
  "queue": { "concurrency": 1, "running": 0, "queued": 0, "completed": 3, "failed": 0, "cancelled": 0, "total": 3 },
  "queuePaused": false,
  "storage": {
    "dataDir": { "path": "/opt/zoedit-studio/out/api-data", "writable": true, "freeBytes": 41328414720, "totalBytes": 52778512384 },
    "outputDir": { "path": "/opt/zoedit-studio/out", "writable": true, "freeBytes": 41328414720, "totalBytes": 52778512384 }
  },
  "memory": { "rssBytes": 148000000, "heapUsedBytes": 52000000, "systemFreeBytes": 1200000000, "systemTotalBytes": 8000000000 }
}
```

### `POST /api/v1/jobs`

Start a generation or render job. Returns immediately with `202`:

```json
{ "jobId": "3f2c…", "status": "queued", "type": "generate" }
```

**Generate from a prompt/script** (AI-coded Remotion scenes → MP4, same as dashboard Export):

```bash
curl -s -X POST http://127.0.0.1:4789/api/v1/jobs \
  -H "Authorization: Bearer $API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "type": "generate",
    "prompt": "A 30 second explainer about how solar panels work",
    "format": { "aspectRatio": "9:16", "fps": 60, "targetDuration": "30", "language": "en" },
    "assets": [],
    "options": { "voiceoverEnabled": true, "sfxEnabled": true, "captionsEnabled": true, "voiceProvider": "edge", "voiceId": "en-US-AriaNeural" }
  }'
```

**Render explicit scenes** (same as dashboard Render — skips AI scene coding):

```bash
curl -s -X POST http://127.0.0.1:4789/api/v1/jobs \
  -H "Authorization: Bearer $API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "type": "render",
    "scenes": [
      { "id": "s1", "title": "Hello", "caption": "Hello world", "narration": "Hello world", "durationSec": 2 }
    ],
    "aspectRatio": "16:9",
    "fps": 30
  }'
```

**Render the saved project** (current project state from the dashboard):

```bash
curl -s -X POST http://127.0.0.1:4789/api/v1/jobs \
  -H "Authorization: Bearer $API_KEY" \
  -H "Content-Type: application/json" \
  -d '{ "type": "render", "project": "current" }'
```

Payload fields:

| Field | Description |
| --- | --- |
| `type` | `generate` (aliases: `export`, `video`) or `render`. Inferred when omitted (`scenes` present → `render`). |
| `prompt` / `script` | Main prompt (or approved voiceover script). Required for `generate` unless `tweakInstruction` is set. |
| `format` | `{ aspectRatio: "9:16" \| "16:9" \| "1:1", fps: 30 \| 60, targetDuration: "auto" \| "30" … , language }` |
| `assets` | Uploaded user-asset list (same shape as dashboard `userAssets`). |
| `scenes` | Scene payloads for `render`. |
| `project` | `"current"` to render the saved project. |
| `options` | Any dashboard export/render option (`brandKit`, `voiceProvider`, `voiceId`, `captionColors`, `tweakInstruction`, `userAssets`, …). Top-level keys win over `options`. |

Errors: `400` validation problem (message explains what is missing), `401` missing/wrong token,
`429` queue full, `503` server shutting down.

### `GET /api/v1/jobs/:id`

```bash
curl -s http://127.0.0.1:4789/api/v1/jobs/$JOB_ID -H "Authorization: Bearer $API_KEY"
```

```json
{
  "jobId": "3f2c…",
  "type": "generate",
  "status": "running",
  "progress": 62,
  "step": "render",
  "etaSec": 48,
  "title": "How solar panels work",
  "cancelRequested": false,
  "createdAt": 1766480000000,
  "startedAt": 1766480002000,
  "completedAt": null,
  "request": { "charCount": 48, "aspectRatio": "9:16", "fps": 60 },
  "output": null,
  "error": null,
  "logCount": 34,
  "logs": [ { "at": 1766480012000, "step": "render", "level": "info", "message": "Segment 1/3: rendering frames 0–359…" } ],
  "links": { "self": "/api/v1/jobs/3f2c…", "cancel": "/api/v1/jobs/3f2c…/cancel", "output": null }
}
```

- `status`: `queued | running | completed | failed | cancelled`
- `logs` is capped (last 40 concise entries, one line each) — never a raw Remotion dump.
- When completed, `output` contains `{ file, name, url, sizeBytes, mimeType }`.

### `POST /api/v1/jobs/:id/cancel`

Gracefully cancels a queued job (immediately) or a running job (aborts Remotion/ffmpeg
child processes and releases the render lock).

```bash
curl -s -X POST http://127.0.0.1:4789/api/v1/jobs/$JOB_ID/cancel \
  -H "Authorization: Bearer $API_KEY"
```

`200 { "jobId": "…", "status": "cancelled", "cancelRequested": true }` ·
`404` unknown job · `409` already completed/failed/cancelled.

### `GET /api/v1/jobs/:id/output`

Streams/downloads the rendered video (supports HTTP range requests for players).

```bash
curl -s -o video.mp4 http://127.0.0.1:4789/api/v1/jobs/$JOB_ID/output \
  -H "Authorization: Bearer $API_KEY"

# Force a download name instead of inline streaming:
curl -s -OJ "http://127.0.0.1:4789/api/v1/jobs/$JOB_ID/output?download=1" \
  -H "Authorization: Bearer $API_KEY"
```

`409` while the job is not completed · `404` missing file · `403` path outside `out/`.

### `GET /api/v1/projects`

Lists the saved current project (topic, scene titles, aspect ratio, fps) and rendered videos.

```bash
curl -s http://127.0.0.1:4789/api/v1/projects -H "Authorization: Bearer $API_KEY"
```

### `GET /api/v1/assets`

Lists uploaded user assets, installed icon libraries, SFX catalog/files, generated
audio files and local map datasets.

```bash
curl -s http://127.0.0.1:4789/api/v1/assets -H "Authorization: Bearer $API_KEY"
```

---

## 4. MCP server

Tools exposed on every transport (identical definitions):

| Tool | Input | Result |
| --- | --- | --- |
| `create_video` | `prompt`/`script`, optional `aspectRatio`, `fps`, `targetDuration`, `voiceover`, `sfx`, `captions`, `scenes`, `options` | `{ jobId, status, type, next }` |
| `get_job_status` | `jobId` | concise status: `status`, `progress`, `step`, `etaSec`, `output`, `error`, last 6 log lines |
| `cancel_job` | `jobId` | `{ jobId, status, cancelRequested }` |
| `list_projects` | – | current project summary + recent renders |
| `list_assets` | – | user assets, icon libraries, SFX, audio, map datasets |
| `render_project` | optional `aspectRatio`, `fps`, `targetDuration`, `options` | `{ jobId, status, type, next }` |

Tool results are always compact JSON. Failures return `isError: true` with
`{ "error": "…", "tool": "…" }` — raw logs are never dumped into the AI context.

### 4.1 Streamable HTTP (remote agents / HTTPS)

- Endpoint: `POST /mcp` (stateless, one transport per request)
- Headers: `Authorization: Bearer <API_KEY>` (when `API_KEY` is set),
  `Content-Type: application/json`, `Accept: application/json, text/event-stream`
- `GET /mcp` / `DELETE /mcp` → `405` (stateless server; use `POST`)

Quick check with curl:

```bash
curl -s -X POST https://your-domain.example/mcp \
  -H "Authorization: Bearer $API_KEY" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'
```

Client config (Streamable HTTP):

```json
{
  "mcpServers": {
    "zoedit-studio": {
      "type": "http",
      "url": "https://your-domain.example/mcp",
      "headers": { "Authorization": "Bearer YOUR_API_KEY" }
    }
  }
}
```

### 4.2 Legacy HTTP+SSE

For clients that only support the SSE transport:

- `GET /mcp/sse` opens the event stream (`Authorization` header required when `API_KEY` is set)
- `POST /mcp/messages?sessionId=<id>` posts JSON-RPC messages (the server advertises the endpoint)

```json
{
  "mcpServers": {
    "zoedit-studio": {
      "type": "sse",
      "url": "https://your-domain.example/mcp/sse",
      "headers": { "Authorization": "Bearer YOUR_API_KEY" }
    }
  }
}
```

### 4.3 stdio (local AI clients)

`bin/zoedit-mcp.mjs` (or `npm run mcp`) starts a stdio MCP server that talks to the
running Zoedit Studio server over HTTP, so local clients like Cline, Claude Desktop,
Cursor and OpenCode can use the same queue and core logic.

```json
{
  "mcpServers": {
    "zoedit-studio": {
      "command": "node",
      "args": ["/opt/zoedit-studio/bin/zoedit-mcp.mjs"],
      "env": {
        "ZOEDIT_API_URL": "http://127.0.0.1:4789",
        "API_KEY": "YOUR_API_KEY"
      }
    }
  }
}
```

On Windows use `C:\\path\\to\\zoedit-studio\\bin\\zoedit-mcp.mjs`.
Start the server first (`zoedit-studio`, `npm --prefix dashboard start`, systemd or Docker).

---

## 5. Running in the background

### 5.1 Linux VPS with systemd

```bash
sudo useradd --system --create-home --shell /usr/sbin/nologin zoedit
sudo git clone https://github.com/ZOF478/zoedit-studio.git /opt/zoedit-studio
sudo chown -R zoedit:zoedit /opt/zoedit-studio

# Dependencies (root + dashboard) and production dashboard build
sudo -u zoedit npm --prefix /opt/zoedit-studio ci --no-audit --no-fund
sudo -u zoedit npm --prefix /opt/zoedit-studio/dashboard ci --legacy-peer-deps --no-audit --no-fund
sudo -u zoedit npm --prefix /opt/zoedit-studio/dashboard run build

# Configuration
sudo -u zoedit cp /opt/zoedit-studio/.env.example /opt/zoedit-studio/.env
sudo -u zoedit nano /opt/zoedit-studio/.env   # set API_KEY, provider keys, MAX_CONCURRENT_RENDERS, ...
sudo chmod 600 /opt/zoedit-studio/.env

# Service
sudo cp /opt/zoedit-studio/deploy/zoedit-api.service /etc/systemd/system/zoedit-api.service
sudo systemctl daemon-reload
sudo systemctl enable --now zoedit-api
sudo systemctl status zoedit-api
sudo journalctl -u zoedit-api -f
```

`ffmpeg` and `ffprobe` must be installed: `sudo apt install ffmpeg`.

### 5.2 Docker / Compose

```bash
cp .env.example .env   # set API_KEY and provider keys
docker compose up -d --build
docker compose logs -f zoedit-api
curl -s http://127.0.0.1:4789/api/v1/health
```

The compose file publishes the port on `127.0.0.1` only and stores the queue,
renders, audio and settings in named volumes.

### 5.3 Nginx + Cloudflare

```nginx
server {
    listen 443 ssl http2;
    server_name api.example.com;

    # ssl_certificate / ssl_certificate_key ... (or use Cloudflare origin cert)

    client_max_body_size 16m;

    location /api/v1/ {
        proxy_pass http://127.0.0.1:4789;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        # Renders are asynchronous; only the output download can be long.
        proxy_read_timeout 600s;
        proxy_buffering off;
    }

    location /mcp {
        proxy_pass http://127.0.0.1:4789;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        # Required for Streamable HTTP / SSE responses
        proxy_set_header Connection "";
        proxy_buffering off;
        proxy_cache off;
        proxy_read_timeout 3600s;
        chunked_transfer_encoding on;
    }
}
```

- The API/MCP routes ignore the dashboard's browser-origin checks and use the
  `Authorization` header instead, so reverse proxies work without extra headers.
- Behind **Cloudflare**: enable WebSockets only if your MCP client uses SSE; for
  `POST /mcp` (Streamable HTTP) make sure response buffering is disabled (Cloudflare
  passes `text/event-stream` through by default). Keep `API_KEY` secret; optionally add a
  Cloudflare Access policy in front of `/mcp` and `/api/v1`.
- The dashboard UI itself remains host-restricted (`ALLOWED_HOSTS`) and is meant for
  localhost/SSH tunnels; expose only `/api/v1` and `/mcp` publicly.

---

## 6. Reliability notes

- **Graceful shutdown** (`SIGINT`/`SIGTERM`): the API layer stops accepting jobs,
  persists `jobs.json`, then the existing shutdown path kills Remotion/ffmpeg child
  processes and closes the HTTP server. `TimeoutStopSec=30` in the unit gives it room.
- **Restart recovery**: queued jobs resume automatically; interrupted running jobs are
  marked `failed` with a clear message.
- **Concurrency**: `MAX_CONCURRENT_RENDERS=1` is the safe default for VPS boxes.
  Increasing it still serializes the actual pipeline through the existing export lock.
- **Dashboard compatibility**: `/api/v1` and `/mcp` are additive; the CLI, dashboard
  routes, CSRF origin checks and `/api/health` response are unchanged.

---

## 7. Verification

```bash
npm run lint                 # root: eslint src + tsc
npm --prefix dashboard run lint
npm run build                # remotion bundle
npm --prefix dashboard run build
npm run test:api             # smoke test: health, jobs, MCP tools (no real render)
```

The smoke test boots the real server with `MAX_CONCURRENT_RENDERS=0`, a temporary
`DATA_DIR` and `API_KEY`, then checks health, job creation/read/cancel, project and
asset listings, and the MCP tool list.

---

## 8. Troubleshooting

| Symptom | Fix |
| --- | --- |
| `401 Unauthorized` | Send `Authorization: Bearer <API_KEY>`; only `/api/v1/health` is public. |
| `409 An export job is already running` (dashboard) | A dashboard export or API job holds the single render slot; wait or cancel it. |
| `429 The job queue is full` | Raise `MAX_QUEUED_JOBS` or wait for running jobs. |
| Job stuck in `queued` | `MAX_CONCURRENT_RENDERS=0` pauses processing, or another job is running. |
| `409 Job output is not ready` | Poll `GET /api/v1/jobs/:id` until `status` is `completed`. |
| MCP client gets `406 Not Acceptable` | Send `Accept: application/json, text/event-stream` (SDK clients do this automatically). |
| stdio MCP says "Could not reach the API" | Start the server first, or set `ZOEDIT_API_URL`/`API_KEY` in the client config. |
