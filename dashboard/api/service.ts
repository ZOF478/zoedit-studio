import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { RenderProjectOptions, StudioApiClient, SubmittedJobSummary } from './client';
import type { ApiConfig } from './config';
import { JobQueue, QueueFullError, QueueShuttingDownError, type QueueRunnerContext } from './jobQueue';
import type { ApiLogger } from './logger';
import type {
  ApiJobRecord,
  StudioAssetsPayload,
  StudioCore,
  StudioJobResult,
  StudioProjectsPayload,
} from './types';
import { clampProgress, normalizeJobSubmission, normalizeJobId } from './validation';

export type SubmitJobOutcome =
  | { ok: true; job: ApiJobRecord }
  | { ok: false; status: number; error: string };

export interface CancelJobOutcome {
  ok: true;
  job: ApiJobRecord;
}
export type CancelJobResult =
  | CancelJobOutcome
  | { ok: false; status: number; error: string };

export interface ApiHealthPayload {
  ok: boolean;
  app: 'zoedit-studio';
  version: string;
  startedAt: string;
  uptimeSec: number;
  now: string;
  node: string;
  queue: ReturnType<JobQueue['counts']>;
  queuePaused: boolean;
  storage: {
    dataDir: { path: string; writable: boolean; freeBytes: number | null; totalBytes: number | null };
    outputDir: { path: string; writable: boolean; freeBytes: number | null; totalBytes: number | null };
  };
  memory: {
    rssBytes: number;
    heapUsedBytes: number;
    systemFreeBytes: number;
    systemTotalBytes: number;
  };
}

function probeStorage(dir: string): {
  path: string;
  writable: boolean;
  freeBytes: number | null;
  totalBytes: number | null;
} {
  let writable = false;
  let freeBytes: number | null = null;
  let totalBytes: number | null = null;
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.accessSync(dir, fs.constants.W_OK);
    writable = true;
  } catch {
    writable = false;
  }
  try {
    const stats = fs.statfsSync(dir);
    const blockSize = Number(stats.bsize);
    freeBytes = Number(stats.bavail) * blockSize;
    totalBytes = Number(stats.blocks) * blockSize;
  } catch {
    freeBytes = null;
    totalBytes = null;
  }
  return { path: dir, writable, freeBytes, totalBytes };
}

export function publicJobView(job: ApiJobRecord): Record<string, unknown> {
  return {
    jobId: job.id,
    id: job.id,
    type: job.type,
    status: job.status,
    progress: job.progress,
    step: job.step,
    etaSec: job.etaSec,
    title: job.title,
    cancelRequested: job.cancelRequested,
    attempts: job.attempts,
    createdAt: job.createdAt,
    startedAt: job.startedAt,
    completedAt: job.completedAt,
    updatedAt: job.updatedAt,
    request: job.request,
    output: job.output
      ? {
          file: job.output.file,
          name: job.output.name,
          url: `/api/v1/jobs/${job.id}/output`,
          sizeBytes: job.output.sizeBytes,
          mimeType: job.output.mimeType,
        }
      : null,
    error: job.error,
    logCount: job.logCount,
    logs: job.logs,
    links: {
      self: `/api/v1/jobs/${job.id}`,
      cancel: job.status === 'queued' || job.status === 'running' ? `/api/v1/jobs/${job.id}/cancel` : null,
      output: job.output ? `/api/v1/jobs/${job.id}/output` : null,
    },
  };
}

export class StudioApiService {
  private readonly queue: JobQueue;
  private readonly startedAt = Date.now();
  private readonly renderJobIds = new Map<string, string>();

  constructor(
    private readonly core: StudioCore,
    private readonly config: ApiConfig,
    private readonly logger: ApiLogger,
    private readonly version: string,
  ) {
    this.queue = new JobQueue({
      concurrency: config.maxConcurrentRenders,
      maxQueued: config.maxQueuedJobs,
      storeFile: config.jobsFile,
      logger,
      runner: (context) => this.runJob(context),
    });
  }

  start(): void {
    try {
      fs.mkdirSync(this.config.dataDir, { recursive: true });
    } catch (error) {
      this.logger.warn(`Could not create DATA_DIR ${this.config.dataDir}.`, error);
    }
    const restored = this.queue.loadFromDisk();
    if (restored > 0) {
      this.logger.info(`Restored ${restored} queued job(s) from ${this.config.jobsFile}.`);
    }
    if (this.config.maxConcurrentRenders === 0) {
      this.logger.warn(
        'MAX_CONCURRENT_RENDERS=0 — job processing is paused; submitted jobs stay queued.',
      );
      return;
    }
    this.queue.schedule();
  }

  shutdown(): void {
    this.queue.shutdown();
  }

  submitJob(rawInput: unknown): SubmitJobOutcome {
    const normalized = normalizeJobSubmission(rawInput);
    if (!normalized.ok) {
      return { ok: false, status: normalized.status, error: normalized.error };
    }

    const { type } = normalized.value;
    let engineBody = normalized.value.engineBody;
    if (type === 'render' && engineBody.project === 'current') {
      const expanded = this.core.expandCurrentProject(engineBody);
      if (!expanded) {
        return {
          ok: false,
          status: 400,
          error: 'There is no saved project to render yet. Create a video or save a project first.',
        };
      }
      engineBody = expanded;
    }

    const validation = this.core.validateJobRequest(type, engineBody);
    if (!validation.ok) {
      return { ok: false, status: validation.status, error: validation.error };
    }

    try {
      const job = this.queue.submit({ type, engineBody });
      this.logger.info(`Queued ${type} job ${job.id}.`);
      return { ok: true, job };
    } catch (error) {
      if (error instanceof QueueFullError) {
        return { ok: false, status: 429, error: error.message };
      }
      if (error instanceof QueueShuttingDownError) {
        return { ok: false, status: 503, error: error.message };
      }
      throw error;
    }
  }

  getJob(jobId: string): ApiJobRecord | null {
    const normalizedId = normalizeJobId(jobId);
    if (!normalizedId) return null;
    return this.queue.get(normalizedId);
  }

  cancelJob(jobId: string): CancelJobResult {
    const normalizedId = normalizeJobId(jobId);
    if (!normalizedId) {
      return { ok: false, status: 400, error: 'Invalid job id.' };
    }
    return this.queue.cancel(normalizedId);
  }

  resolveOutputPath(job: ApiJobRecord): string | null {
    if (!job.output?.file) return null;
    const outputRoot = path.resolve(this.config.outDir);
    const resolved = path.resolve(this.config.projectRoot, job.output.file);
    if (resolved !== outputRoot && !resolved.startsWith(`${outputRoot}${path.sep}`)) {
      return null;
    }
    return resolved;
  }

  listProjects(): StudioProjectsPayload {
    return this.core.listProjects();
  }

  listAssets(): StudioAssetsPayload {
    return this.core.listAssets();
  }

  queueCounts(): ReturnType<JobQueue['counts']> {
    return this.queue.counts();
  }

  isShuttingDown(): boolean {
    return this.queue.isShuttingDown;
  }

  health(): ApiHealthPayload {
    const memory = process.memoryUsage();
    const queue = this.queue.counts();
    return {
      ok: true,
      app: 'zoedit-studio',
      version: this.version,
      startedAt: new Date(this.startedAt).toISOString(),
      uptimeSec: Math.round((Date.now() - this.startedAt) / 1000),
      now: new Date().toISOString(),
      node: process.version,
      queue,
      queuePaused: this.config.maxConcurrentRenders === 0,
      storage: {
        dataDir: probeStorage(this.config.dataDir),
        outputDir: probeStorage(this.config.outDir),
      },
      memory: {
        rssBytes: memory.rss,
        heapUsedBytes: memory.heapUsed,
        systemFreeBytes: os.freemem(),
        systemTotalBytes: os.totalmem(),
      },
    };
  }

  private async runJob(context: QueueRunnerContext): Promise<void> {
    const jobId = context.job.id;
    context.onCancelRequested(() => {
      const renderJobId = this.renderJobIds.get(jobId);
      if (renderJobId) {
        this.core.cancelJobExecution(renderJobId, 'Job was cancelled via the API.');
      }
    });

    const payload = this.queue.getPayload(jobId);
    if (!payload) {
      throw new Error('The queued job payload is missing. Submit the job again.');
    }

    this.logger.info(`Starting ${context.job.type} job ${jobId}.`);
    let result: StudioJobResult;
    try {
      result = await this.core.executeJob(context.job.type, payload, {
        isCancelled: () => context.isCancelled(),
        onRenderJobCreated: (renderJobId) => {
          this.renderJobIds.set(jobId, renderJobId);
          context.setRenderJobId(renderJobId);
        },
        onStep: (step, _status, progress) => {
          context.update({ status: 'running', step, progress: clampProgress(progress) });
        },
        onLog: (step, level, message) => {
          context.log(step || null, level, message);
        },
        onEvent: (name, eventPayload) => {
          const remaining = Number(eventPayload.remainingSec);
          if (name === 'time' && Number.isFinite(remaining)) {
            context.update({ etaSec: Math.max(0, Math.round(remaining)) });
          }
        },
        onComplete: () => {
          context.update({ progress: 100 });
        },
      });
    } finally {
      this.renderJobIds.delete(jobId);
    }

    if (result.status === 'completed' && result.output) {
      const completedAt = Date.now();
      context.update({
        status: 'completed',
        progress: 100,
        completedAt,
        error: null,
        title: result.title,
        step: 'done',
        etaSec: null,
        output: {
          file: result.output.file,
          name: result.output.name,
          url: `/api/v1/jobs/${jobId}/output`,
          sizeBytes: result.output.sizeBytes,
          mimeType: 'video/mp4',
        },
      });
      this.logger.info(`Job ${jobId} completed: ${result.output.file}`);
      return;
    }

    if (result.status === 'cancelled') {
      context.update({
        status: 'cancelled',
        completedAt: Date.now(),
        error: result.error || 'Job was cancelled.',
        step: 'cancelled',
        etaSec: null,
      });
      this.logger.info(`Job ${jobId} was cancelled.`);
      return;
    }

    context.update({
      status: 'failed',
      completedAt: Date.now(),
      error: result.error || 'Job failed.',
      etaSec: null,
    });
    this.logger.warn(`Job ${jobId} failed: ${result.error || 'unknown error'}`);
  }

}

/**
 * In-process client used by the MCP endpoint mounted on the same server.
 * Shares the exact same service instance as the REST routes.
 */
export function createLocalStudioClient(service: StudioApiService): StudioApiClient {
  const submit = (input: Record<string, unknown>): SubmittedJobSummary => {
    const outcome = service.submitJob(input);
    if (!outcome.ok) throw new Error(outcome.error);
    return { jobId: outcome.job.id, status: outcome.job.status, type: outcome.job.type };
  };

  return {
    async submitJob(input) {
      return submit(input);
    },
    async getJob(jobId) {
      const job = service.getJob(jobId);
      if (!job) throw new Error(`Job ${jobId} was not found.`);
      return job;
    },
    async cancelJob(jobId) {
      const outcome = service.cancelJob(jobId);
      if (!outcome.ok) throw new Error(outcome.error);
      return {
        jobId: outcome.job.id,
        status: outcome.job.status,
        cancelRequested: outcome.job.cancelRequested,
      };
    },
    async listProjects() {
      return service.listProjects();
    },
    async listAssets() {
      return service.listAssets();
    },
    async renderProject(options?: RenderProjectOptions) {
      return submit({
        type: 'render',
        project: 'current',
        aspectRatio: options?.aspectRatio,
        fps: options?.fps,
        targetDuration: options?.targetDuration,
        options: options?.options,
      });
    },
  };
}
