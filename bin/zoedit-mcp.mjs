#!/usr/bin/env node
// Launches the Zoedit Studio MCP server in stdio mode for local AI clients
// (Claude Desktop, Cursor, Cline, OpenCode, ...). The stdio server talks to the
// running Zoedit Studio API (default http://127.0.0.1:4789) over HTTP.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');
const DASHBOARD_DIR = path.join(PROJECT_ROOT, 'dashboard');
const TSX_CLI = path.join(DASHBOARD_DIR, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const ENTRY = path.join(DASHBOARD_DIR, 'api', 'mcpStdio.ts');

if (!fs.existsSync(TSX_CLI) || !fs.existsSync(ENTRY)) {
  console.error(
    'zoedit-mcp: dashboard dependencies are missing. Run "npm --prefix dashboard install --legacy-peer-deps" first.',
  );
  process.exit(1);
}

const child = spawn(process.execPath, [TSX_CLI, ENTRY], {
  cwd: DASHBOARD_DIR,
  env: process.env,
  stdio: 'inherit',
  windowsHide: true,
});

child.once('error', (error) => {
  console.error(`zoedit-mcp: failed to start: ${error.message}`);
  process.exit(1);
});
child.once('exit', (code, signal) => {
  process.exit(signal ? 0 : code ?? 1);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    if (!child.killed) child.kill(signal);
  });
}
