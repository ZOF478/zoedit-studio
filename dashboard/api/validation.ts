import type { ApiJobType } from './types';

export type JobSubmission = {
  type: ApiJobType;
  engineBody: Record<string, unknown>;
};

export type JobSubmissionResult =
  | { ok: true; value: JobSubmission }
  | { ok: false; status: number; error: string };

const JOB_ID_PATTERN = /^[A-Za-z0-9-]{8,64}$/;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function isApiSurfacePath(requestPath: string): boolean {
  return (
    requestPath === '/api/v1' ||
    requestPath.startsWith('/api/v1/') ||
    requestPath === '/mcp' ||
    requestPath.startsWith('/mcp/')
  );
}

export function normalizeJobId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return JOB_ID_PATTERN.test(trimmed) ? trimmed : null;
}

function firstString(...values: unknown[]): string | undefined {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value;
  }
  return undefined;
}

const JOB_TYPE_ALIASES: Record<string, ApiJobType> = {
  generate: 'generate',
  generation: 'generate',
  export: 'generate',
  video: 'generate',
  full: 'generate',
  render: 'render',
  rerender: 'render',
};

const FORMAT_KEYS = [
  'aspectRatio',
  'fps',
  'targetDuration',
  'language',
  'scriptLanguage',
  'captionsEnabled',
  'voiceoverEnabled',
] as const;

const ENVELOPE_KEYS = new Set([
  'type',
  'prompt',
  'script',
  'topic',
  'format',
  'assets',
  'options',
  'scenes',
  'project',
]);

/**
 * Accepts the public REST/MCP job payload and maps it onto the exact body shape
 * the dashboard routes already understand (`/api/export/start`, `/api/render/start`).
 */
export function normalizeJobSubmission(raw: unknown): JobSubmissionResult {
  if (!isRecord(raw)) {
    return { ok: false, status: 400, error: 'Request body must be a JSON object.' };
  }

  const options = isRecord(raw.options) ? raw.options : {};
  const format = isRecord(raw.format) ? raw.format : {};
  const explicitType = typeof raw.type === 'string' ? raw.type.trim().toLowerCase() : '';
  const hasScenes = Array.isArray(raw.scenes) && raw.scenes.length > 0;
  const typeKey = explicitType || (hasScenes ? 'render' : 'generate');
  const type = JOB_TYPE_ALIASES[typeKey];
  if (!type) {
    return {
      ok: false,
      status: 400,
      error: `Unsupported job type "${typeKey}". Use "generate" or "render".`,
    };
  }

  const engineBody: Record<string, unknown> = { ...options };
  for (const [key, value] of Object.entries(raw)) {
    if (ENVELOPE_KEYS.has(key)) continue;
    if (value !== undefined) engineBody[key] = value;
  }

  const prompt = firstString(raw.prompt, raw.script, raw.topic);
  if (prompt !== undefined) engineBody.prompt = prompt;

  for (const key of FORMAT_KEYS) {
    if (format[key] !== undefined) engineBody[key] = format[key];
  }

  const assets = raw.assets ?? raw.userAssets;
  if (assets !== undefined) engineBody.userAssets = assets;
  if (raw.scenes !== undefined) engineBody.scenes = raw.scenes;
  if (raw.project !== undefined) engineBody.project = raw.project;

  if (engineBody.uiLanguage === undefined) engineBody.uiLanguage = 'en';

  return { ok: true, value: { type, engineBody } };
}

export function summarizeJobRequest(engineBody: Record<string, unknown>): {
  charCount?: number;
  sceneCount?: number;
  aspectRatio?: string;
  fps?: number;
} {
  const summary: {
    charCount?: number;
    sceneCount?: number;
    aspectRatio?: string;
    fps?: number;
  } = {};
  const scriptText = firstString(engineBody.prompt, engineBody.voiceoverScript);
  if (scriptText) summary.charCount = scriptText.length;
  if (Array.isArray(engineBody.scenes)) summary.sceneCount = engineBody.scenes.length;
  if (typeof engineBody.aspectRatio === 'string' && engineBody.aspectRatio.trim()) {
    summary.aspectRatio = engineBody.aspectRatio.trim();
  }
  const fps = Number(engineBody.fps);
  if (Number.isFinite(fps) && fps > 0) summary.fps = fps;
  return summary;
}

export function clampProgress(value: unknown): number {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return 0;
  return Math.min(100, Math.max(0, Math.round(numeric)));
}
