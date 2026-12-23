#!/usr/bin/env node
// Minimal smoke test for the Zoedit Studio REST API + MCP server.
// Boots the real dashboard server with an isolated DATA_DIR and a paused queue
// (MAX_CONCURRENT_RENDERS=0) so no heavy render is started.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');
const DASHBOARD_DIR = path.join(PROJECT_ROOT, 'dashboard');
const TSX_CLI = path.join(DASHBOARD_DIR, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const API_KEY = 'smoke-test-api-key';

const results = [];
let failures = 0;

function record(name, ok, detail = '') {
  results.push({ name, ok, detail });
  if (!ok) failures += 1;
  const icon = ok ? 'PASS' : 'FAIL';
  console.log(`  [${icon}] ${name}${detail ? ` — ${detail}` : ''}`);
}

function assertCheck(name, condition, detail = '') {
  record(name, Boolean(condition), detail);
}

function findFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForHealth(baseUrl, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${baseUrl}/api/v1/health`, {
        signal: AbortSignal.timeout(1500),
      });
      if (response.ok) return true;
    } catch {
      // Server not ready yet.
    }
    await delay(500);
  }
  return false;
}

async function request(baseUrl, method, routePath, { body, apiKey, headers = {} } = {}) {
  const requestHeaders = { Accept: 'application/json', ...headers };
  if (body !== undefined) requestHeaders['Content-Type'] = 'application/json';
  if (apiKey) requestHeaders.Authorization = `Bearer ${apiKey}`;
  const response = await fetch(`${baseUrl}${routePath}`, {
    method,
    headers: requestHeaders,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: response.status, json, text, headers: response.headers };
}

function parseMcpPayload(text) {
  const trimmed = text.trim();
  if (trimmed.startsWith('{')) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return null;
    }
  }
  const dataLines = text
    .split(/\r?\n/)
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trim())
    .filter(Boolean);
  for (const line of dataLines) {
    try {
      const parsed = JSON.parse(line);
      if (parsed && typeof parsed === 'object' && ('result' in parsed || 'error' in parsed)) {
        return parsed;
      }
    } catch {
      // Keep scanning.
    }
  }
  return null;
}

async function main() {
  if (!fs.existsSync(TSX_CLI)) {
    console.error(
      'smoke: dashboard dependencies are missing. Run "npm --prefix dashboard install --legacy-peer-deps".',
    );
    process.exit(1);
  }

  const port = await findFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zoedit-smoke-'));
  const output = [];

  const child = spawn(process.execPath, [TSX_CLI, 'server.ts'], {
    cwd: DASHBOARD_DIR,
    env: {
      ...process.env,
      PORT: String(port),
      HOST: '127.0.0.1',
      NODE_ENV: 'production',
      ZOEDIT_DASHBOARD: '0',
      DATA_DIR: dataDir,
      API_KEY,
      MAX_CONCURRENT_RENDERS: '0',
      LOG_LEVEL: 'warn',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  child.stdout.on('data', (chunk) => output.push(chunk.toString('utf8')));
  child.stderr.on('data', (chunk) => output.push(chunk.toString('utf8')));

  try {
    console.log(`smoke: starting server on ${baseUrl} (DATA_DIR=${dataDir})`);
    const ready = await waitForHealth(baseUrl, 120_000);
    if (!ready) {
      console.error('smoke: server did not become healthy within 120s.');
      console.error(output.join('').split(/\r?\n/).slice(-40).join('\n'));
      process.exitCode = 1;
      return;
    }

    console.log('smoke: running REST API checks');
    const health = await request(baseUrl, 'GET', '/api/v1/health');
    assertCheck('GET /api/v1/health returns 200', health.status === 200, `status ${health.status}`);
    assertCheck(
      'health payload reports the app',
      health.json?.ok === true && health.json?.app === 'zoedit-studio',
    );
    assertCheck(
      'health reports queue + storage readiness',
      typeof health.json?.queue?.queued === 'number' &&
        health.json?.queue?.concurrency === 0 &&
        typeof health.json?.storage?.dataDir?.writable === 'boolean',
    );

    const unauthorized = await request(baseUrl, 'POST', '/api/v1/jobs', {
      body: { type: 'generate', prompt: 'unauthorized request' },
    });
    assertCheck(
      'POST /api/v1/jobs without API key is rejected',
      unauthorized.status === 401,
      `status ${unauthorized.status}`,
    );

    const invalid = await request(baseUrl, 'POST', '/api/v1/jobs', {
      apiKey: API_KEY,
      body: { type: 'render', scenes: [] },
    });
    assertCheck('invalid render request returns 400', invalid.status === 400, `status ${invalid.status}`);

    const created = await request(baseUrl, 'POST', '/api/v1/jobs', {
      apiKey: API_KEY,
      body: {
        type: 'generate',
        prompt: 'Smoke test video about the solar system',
        format: { aspectRatio: '9:16', fps: 30 },
        options: { voiceoverEnabled: false },
      },
    });
    const jobId = created.json?.jobId;
    assertCheck(
      'POST /api/v1/jobs queues a job',
      created.status === 202 && typeof jobId === 'string' && created.json?.status === 'queued',
      `status ${created.status}, jobId ${jobId ?? 'missing'}`,
    );

    if (jobId) {
      const statusResponse = await request(baseUrl, 'GET', `/api/v1/jobs/${jobId}`, {
        apiKey: API_KEY,
      });
      assertCheck(
        'GET /api/v1/jobs/:id returns the queued job',
        statusResponse.status === 200 &&
          statusResponse.json?.jobId === jobId &&
          statusResponse.json?.status === 'queued',
        `status ${statusResponse.status}`,
      );

      const outputResponse = await request(baseUrl, 'GET', `/api/v1/jobs/${jobId}/output`, {
        apiKey: API_KEY,
      });
      assertCheck(
        'GET /api/v1/jobs/:id/output returns 409 while not completed',
        outputResponse.status === 409,
        `status ${outputResponse.status}`,
      );

      const cancelResponse = await request(baseUrl, 'POST', `/api/v1/jobs/${jobId}/cancel`, {
        apiKey: API_KEY,
        body: {},
      });
      assertCheck(
        'POST /api/v1/jobs/:id/cancel cancels a queued job',
        cancelResponse.status === 200 && cancelResponse.json?.status === 'cancelled',
        `status ${cancelResponse.status}, job status ${cancelResponse.json?.status ?? 'unknown'}`,
      );

      const afterCancel = await request(baseUrl, 'GET', `/api/v1/jobs/${jobId}`, {
        apiKey: API_KEY,
      });
      assertCheck(
        'job status is cancelled after cancel',
        afterCancel.json?.status === 'cancelled',
        `status ${afterCancel.json?.status ?? 'unknown'}`,
      );
    }

    const missingJob = await request(
      baseUrl,
      'GET',
      '/api/v1/jobs/00000000-0000-0000-0000-000000000000',
      { apiKey: API_KEY },
    );
    assertCheck('unknown job id returns 404', missingJob.status === 404, `status ${missingJob.status}`);

    const unknownRoute = await request(baseUrl, 'GET', '/api/v1/does-not-exist', {
      apiKey: API_KEY,
    });
    assertCheck(
      'unknown API route returns JSON 404',
      unknownRoute.status === 404 && Boolean(unknownRoute.json?.error),
    );

    const projects = await request(baseUrl, 'GET', '/api/v1/projects', { apiKey: API_KEY });
    assertCheck(
      'GET /api/v1/projects returns project listing',
      projects.status === 200 && Array.isArray(projects.json?.renders),
      `status ${projects.status}`,
    );

    const assets = await request(baseUrl, 'GET', '/api/v1/assets', { apiKey: API_KEY });
    assertCheck(
      'GET /api/v1/assets lists assets',
      assets.status === 200 &&
        Array.isArray(assets.json?.userAssets) &&
        Array.isArray(assets.json?.sfx?.catalog),
      `status ${assets.status}`,
    );

    console.log('smoke: running MCP checks');
    const mcpUnauthorized = await request(baseUrl, 'POST', '/mcp', {
      headers: { Accept: 'application/json, text/event-stream' },
      body: { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} },
    });
    assertCheck(
      'POST /mcp without API key is rejected',
      mcpUnauthorized.status === 401,
      `status ${mcpUnauthorized.status}`,
    );

    const mcpTools = await request(baseUrl, 'POST', '/mcp', {
      apiKey: API_KEY,
      headers: { Accept: 'application/json, text/event-stream' },
      body: { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} },
    });
    const mcpToolsPayload = parseMcpPayload(mcpTools.text);
    const toolNames = (mcpToolsPayload?.result?.tools ?? []).map((tool) => tool.name).sort();
    const expectedTools = [
      'cancel_job',
      'create_video',
      'get_job_status',
      'list_assets',
      'list_projects',
      'render_project',
    ];
    assertCheck(
      'MCP tools/list exposes the six studio tools',
      mcpTools.status === 200 && expectedTools.every((name) => toolNames.includes(name)),
      `tools: ${toolNames.join(', ') || 'none'}`,
    );

    const mcpCall = await request(baseUrl, 'POST', '/mcp', {
      apiKey: API_KEY,
      headers: { Accept: 'application/json, text/event-stream' },
      body: {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'list_projects', arguments: {} },
      },
    });
    const mcpCallPayload = parseMcpPayload(mcpCall.text);
    const callText = mcpCallPayload?.result?.content?.[0]?.text ?? '';
    let callJson = null;
    try {
      callJson = JSON.parse(callText);
    } catch {
      callJson = null;
    }
    assertCheck(
      'MCP tools/call list_projects returns structured JSON',
      mcpCall.status === 200 && mcpCallPayload?.result?.isError !== true && callJson !== null,
      `status ${mcpCall.status}`,
    );

    console.log('');
    console.log(`smoke: ${results.length - failures}/${results.length} checks passed.`);
  } finally {
    if (!child.killed) {
      if (process.platform === 'win32') child.kill();
      else child.kill('SIGTERM');
    }
    const exited = await Promise.race([
      new Promise((resolve) => child.once('exit', () => resolve(true))),
      delay(8000).then(() => false),
    ]);
    if (!exited) {
      try {
        child.kill('SIGKILL');
      } catch {
        // Already gone.
      }
    }
    try {
      fs.rmSync(dataDir, { recursive: true, force: true });
    } catch {
      // Temp cleanup is best effort.
    }
    if (failures > 0) {
      console.error('');
      console.error('smoke: last server output:');
      console.error(output.join('').split(/\r?\n/).slice(-40).join('\n'));
    }
    process.exitCode = failures > 0 ? 1 : 0;
  }
}

main().catch((error) => {
  console.error(`smoke: ${error instanceof Error ? error.stack : String(error)}`);
  process.exitCode = 1;
});
