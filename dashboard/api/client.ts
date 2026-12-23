import type {
  ApiJobRecord,
  ApiJobStatus,
  ApiJobType,
  StudioAssetsPayload,
  StudioProjectsPayload,
} from './types';

export interface SubmittedJobSummary {
  jobId: string;
  status: ApiJobStatus;
  type: ApiJobType;
}

export interface RenderProjectOptions {
  aspectRatio?: string;
  fps?: number;
  targetDuration?: string | number;
  options?: Record<string, unknown>;
}

/**
 * Thin capability client used by the MCP tools. The same tool definitions run
 * in-process (mounted at `/mcp`) and over HTTP from `stdio` mode.
 */
export interface StudioApiClient {
  submitJob(input: Record<string, unknown>): Promise<SubmittedJobSummary>;
  getJob(jobId: string): Promise<ApiJobRecord>;
  cancelJob(jobId: string): Promise<{ jobId: string; status: ApiJobStatus; cancelRequested: boolean }>;
  listProjects(): Promise<StudioProjectsPayload>;
  listAssets(): Promise<StudioAssetsPayload>;
  renderProject(options?: RenderProjectOptions): Promise<SubmittedJobSummary>;
}

export class StudioApiError extends Error {
  constructor(
    message: string,
    readonly statusCode: number | null = null,
  ) {
    super(message);
    this.name = 'StudioApiError';
  }
}

interface HttpStudioClientOptions {
  baseUrl: string;
  apiKey?: string;
  timeoutMs?: number;
}

export function createHttpStudioClient(options: HttpStudioClientOptions): StudioApiClient {
  const baseUrl = options.baseUrl.replace(/\/+$/, '');
  const timeoutMs = options.timeoutMs ?? 30_000;

  const request = async <T>(method: 'GET' | 'POST', routePath: string, body?: unknown): Promise<T> => {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (options.apiKey) headers.Authorization = `Bearer ${options.apiKey}`;

    let response: Awaited<ReturnType<typeof fetch>>;
    try {
      response = await fetch(`${baseUrl}${routePath}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new StudioApiError(
        `Could not reach the Zoedit Studio API at ${baseUrl} (${message}). Start the server with "zoedit-studio" or set ZOEDIT_API_URL.`,
      );
    }

    const text = await response.text();
    let payload: unknown = null;
    try {
      payload = text ? JSON.parse(text) : null;
    } catch {
      payload = null;
    }

    if (!response.ok) {
      const errorMessage =
        payload && typeof payload === 'object' && typeof (payload as { error?: unknown }).error === 'string'
          ? (payload as { error: string }).error
          : `The Zoedit Studio API returned HTTP ${response.status}.`;
      throw new StudioApiError(errorMessage, response.status);
    }
    return payload as T;
  };

  const toJobSummary = (payload: unknown): SubmittedJobSummary => {
    const record = (payload ?? {}) as Partial<ApiJobRecord> & { jobId?: string };
    return {
      jobId: String(record.jobId ?? record.id ?? ''),
      status: (record.status ?? 'queued') as ApiJobStatus,
      type: (record.type ?? 'generate') as ApiJobType,
    };
  };

  const client: StudioApiClient = {
    async submitJob(input) {
      return toJobSummary(await request('POST', '/api/v1/jobs', input));
    },
    async getJob(jobId) {
      const payload = await request<ApiJobRecord & { jobId?: string }>(
        'GET',
        `/api/v1/jobs/${encodeURIComponent(jobId)}`,
      );
      return {
        ...payload,
        id: payload.id ?? payload.jobId ?? jobId,
        logs: Array.isArray(payload.logs) ? payload.logs : [],
      };
    },
    async cancelJob(jobId) {
      const payload = await request<{ jobId: string; status: ApiJobStatus; cancelRequested?: boolean }>(
        'POST',
        `/api/v1/jobs/${encodeURIComponent(jobId)}/cancel`,
        {},
      );
      return {
        jobId: payload.jobId ?? jobId,
        status: payload.status ?? 'cancelled',
        cancelRequested: Boolean(payload.cancelRequested),
      };
    },
    async listProjects() {
      return request<StudioProjectsPayload>('GET', '/api/v1/projects');
    },
    async listAssets() {
      return request<StudioAssetsPayload>('GET', '/api/v1/assets');
    },
    async renderProject(renderOptions) {
      return toJobSummary(
        await request('POST', '/api/v1/jobs', {
          type: 'render',
          project: 'current',
          aspectRatio: renderOptions?.aspectRatio,
          fps: renderOptions?.fps,
          targetDuration: renderOptions?.targetDuration,
          options: renderOptions?.options,
        }),
      );
    },
  };

  return client;
}
