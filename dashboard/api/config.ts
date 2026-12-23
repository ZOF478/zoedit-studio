import path from 'node:path';

export type ApiLogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface ApiConfig {
  projectRoot: string;
  outDir: string;
  dataDir: string;
  jobsFile: string;
  apiKey: string;
  maxConcurrentRenders: number;
  maxQueuedJobs: number;
  logLevel: ApiLogLevel;
  mcpEnabled: boolean;
  host: string;
  port: number;
}

export const DEFAULT_MAX_CONCURRENT_RENDERS = 1;
export const DEFAULT_MAX_QUEUED_JOBS = 100;
export const MAX_CONCURRENT_RENDERS_LIMIT = 8;

export function normalizeLogLevel(value: string | undefined): ApiLogLevel {
  const raw = (value ?? '').trim().toLowerCase();
  if (raw === 'debug' || raw === 'info' || raw === 'warn' || raw === 'error') return raw;
  return 'info';
}

export function parseBooleanSetting(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  const normalized = value.trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(normalized)) return true;
  if (['0', 'false', 'no', 'off'].includes(normalized)) return false;
  return fallback;
}

function parseIntegerSetting(value: string | undefined, fallback: number, min: number, max: number): number {
  const parsed = Number.parseInt((value ?? '').trim(), 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

/**
 * Resolves the REST API / MCP configuration from `.env` style variables.
 * Every value has a safe default so the server also runs with an empty environment.
 */
export function resolveApiConfig(
  env: NodeJS.ProcessEnv,
  options: { projectRoot: string; host: string; port: number },
): ApiConfig {
  const projectRoot = options.projectRoot;
  const outDir = path.join(projectRoot, 'out');
  const rawDataDir = (env.DATA_DIR ?? '').trim();
  const dataDir = rawDataDir ? path.resolve(projectRoot, rawDataDir) : path.join(outDir, 'api-data');
  const apiKey = (env.API_KEY ?? env.ZOEDIT_API_KEY ?? '').trim();
  const maxConcurrentRenders = parseIntegerSetting(
    env.MAX_CONCURRENT_RENDERS,
    DEFAULT_MAX_CONCURRENT_RENDERS,
    0,
    MAX_CONCURRENT_RENDERS_LIMIT,
  );
  const maxQueuedJobs = parseIntegerSetting(
    env.MAX_QUEUED_JOBS,
    DEFAULT_MAX_QUEUED_JOBS,
    1,
    5000,
  );

  return {
    projectRoot,
    outDir,
    dataDir,
    jobsFile: path.join(dataDir, 'jobs.json'),
    apiKey,
    maxConcurrentRenders,
    maxQueuedJobs,
    logLevel: normalizeLogLevel(env.LOG_LEVEL),
    mcpEnabled: parseBooleanSetting(env.ZOEDIT_MCP, true),
    host: options.host,
    port: options.port,
  };
}
