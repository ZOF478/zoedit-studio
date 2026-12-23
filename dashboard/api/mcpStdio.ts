import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createHttpStudioClient } from './client';
import { buildStudioMcpServer } from './mcpTools';

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const DASHBOARD_DIR = path.resolve(MODULE_DIR, '..');
const PROJECT_ROOT = path.resolve(DASHBOARD_DIR, '..');

dotenv.config({ path: path.join(PROJECT_ROOT, '.env'), quiet: true });
dotenv.config({ path: path.join(DASHBOARD_DIR, '.env'), quiet: true });

function readVersion(): string {
  try {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(PROJECT_ROOT, 'package.json'), 'utf8'),
    ) as { version?: string };
    return pkg.version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
}

async function main(): Promise<void> {
  const port = process.env.PORT?.trim() || '4789';
  const apiUrl = (process.env.ZOEDIT_API_URL?.trim() || `http://127.0.0.1:${port}`).replace(
    /\/+$/,
    '',
  );
  const apiKey = (process.env.API_KEY || process.env.ZOEDIT_API_KEY || '').trim();

  const client = createHttpStudioClient({ baseUrl: apiUrl, apiKey });
  const server = buildStudioMcpServer(client, { version: readVersion() });
  const transport = new StdioServerTransport();
  await server.connect(transport);
  // stdout is reserved for JSON-RPC frames; diagnostics go to stderr only.
  console.error(
    `[zoedit-mcp] stdio MCP server ready. API: ${apiUrl}${apiKey ? ' (bearer auth enabled)' : ''}`,
  );
}

main().catch((error) => {
  console.error(`[zoedit-mcp] failed to start: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
