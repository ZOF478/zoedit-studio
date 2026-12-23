import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { ApiLogger } from './logger';
import type {
  ApiJobLogEntry,
  ApiJobRecord,
  ApiJobStatus,
  ApiJobType,
  ApiLogEntryLevel,
} from './types';
import { clampProgress, summarizeJobRequest } from './validation';

export class QueueFullError extends Error {}
export class QueueShuttingDownError extends Error {}

export const DEFAULT_MAX_LOG_ENTRIES = 40;
const MAX_LOG_MESSAGE_LENGTH = 320;
const MAX_RETAINED_JOBS = 200;
const PERSIST_DEBOUNCE_MS = 250;
const TERMINAL_STATUSES = new Set<ApiJobStatus>(['completed', 'failed', 'cancelled']);

export interface QueueRunnerContext {
  job: ApiJobRecord;
  update(patch: Partial<ApiJobRecord>): void;
  log(step: string | null, level: ApiLogEntryLevel, message: string): void;
  isCancelled(): boolean;
  setRenderJobId(renderJobId: string): void;
  onCancelRequested(handler: () => void): void;
}

export type QueueRunner = (ctx: QueueRunnerContext) => Promise<void>;

export interface JobQueueOptions {
  concurrency: number;
  maxQueued: number;
  storeFile: string;
  logger: ApiLogger;
  runner: QueueRunner;
  maxLogEntries?: number;
}

interface PersistedStore {
  version: 1;
  updatedAt: number;
  jobs: ApiJobRecord[];
  payloads: Record<string, Record<string, unknown>>;
}

interface ActiveRun {
  record: ApiJobRecord;
  cancelHandler: (() => void) | null;
}

export function isTerminalJobStatus(status: ApiJobStatus): boolean {
  return TERMINAL_STATUSES.has(status);
}

/**
 * Lightweight persistent job queue.
 *
 * - Job state is written to a single JSON file inside `DATA_DIR` so status
 *   survives restarts.
 * - At most `concurrency` jobs execute at the same time. `concurrency = 0`
 *   pauses processing completely (queued jobs stay queued).
 * - Queued jobs are re-scheduled after a restart; jobs that were running when
 *   the process died are marked as failed because their child processes are gone.
 */
export class JobQueue {
  private readonly jobs = new Map<string, ApiJobRecord>();
  private readonly creationOrder: string[] = [];
  private readonly payloads = new Map<string, Record<string, unknown>>();
  private readonly active = new Map<string, ActiveRun>();
  private readonly maxLogEntries: number;
  private readonly logger: ApiLogger;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private shuttingDown = false;

  constructor(private readonly options: JobQueueOptions) {
    this.logger = options.logger;
    this.maxLogEntries = Math.max(1, options.maxLogEntries ?? DEFAULT_MAX_LOG_ENTRIES);
  }

  get concurrency(): number {
    return this.options.concurrency;
  }

  get isShuttingDown(): boolean {
    return this.shuttingDown;
  }

  get runningCount(): number {
    return this.active.size;
  }

  /**
   * Loads persisted state, repairs interrupted jobs and returns how many queued
   * jobs are ready to be scheduled.
   */
  loadFromDisk(): number {
    let parsed: unknown = null;
    try {
      if (fs.existsSync(this.options.storeFile)) {
        parsed = JSON.parse(fs.readFileSync(this.options.storeFile, 'utf8'));
      }
    } catch (error) {
      this.logger.warn(
        `Could not read persisted queue state from ${this.options.storeFile} — starting with an empty queue.`,
        error,
      );
    }

    const store = parsed && typeof parsed === 'object' ? (parsed as Partial<PersistedStore>) : null;
    const storedJobs = Array.isArray(store?.jobs) ? store.jobs : [];
    const storedPayloads =
      store?.payloads && typeof store.payloads === 'object' ? store.payloads : {};

    for (const rawJob of storedJobs) {
      const record = this.hydrateRecord(rawJob);
      if (!record) continue;
      if (record.status === 'running') {
        record.status = 'failed';
        record.cancelRequested = false;
        record.completedAt = Date.now();
        record.updatedAt = Date.now();
        record.error =
          record.error ||
          'The server restarted while this job was running. Submit the job again.';
      }
      if (record.status === 'queued') {
        const payload = storedPayloads[record.id];
        if (!payload || typeof payload !== 'object') {
          record.status = 'failed';
          record.completedAt = Date.now();
          record.error = 'The queued job payload was missing after restart. Submit the job again.';
        } else {
          this.payloads.set(record.id, payload);
        }
      }
      this.jobs.set(record.id, record);
      this.creationOrder.push(record.id);
    }

    this.trimHistory();
    this.persist();
    return this.queuedRecords().length;
  }

  schedule(): void {
    if (this.shuttingDown) return;
    const limit = this.options.concurrency;
    if (limit <= 0) return;

    while (this.active.size < limit) {
      const next = this.queuedRecords()[0];
      if (!next) break;
      this.startJob(next);
    }
  }

  submit(input: { type: ApiJobType; engineBody: Record<string, unknown> }): ApiJobRecord {
    if (this.shuttingDown) {
      throw new QueueShuttingDownError('The server is shutting down and is not accepting new jobs.');
    }
    const queuedCount = this.queuedRecords().length;
    if (queuedCount >= this.options.maxQueued) {
      throw new QueueFullError(
        `The job queue is full (${queuedCount}/${this.options.maxQueued} queued). Wait for running jobs to finish or cancel a queued job.`,
      );
    }

    const now = Date.now();
    const record: ApiJobRecord = {
      id: crypto.randomUUID(),
      type: input.type,
      status: 'queued',
      title: null,
      createdAt: now,
      startedAt: null,
      completedAt: null,
      updatedAt: now,
      progress: 0,
      step: 'queued',
      etaSec: null,
      attempts: 0,
      cancelRequested: false,
      logs: [],
      logCount: 0,
      output: null,
      error: null,
      request: summarizeJobRequest(input.engineBody),
      renderJobId: null,
    };

    this.jobs.set(record.id, record);
    this.creationOrder.push(record.id);
    this.payloads.set(record.id, input.engineBody);
    this.trimHistory();
    this.persist();
    this.schedule();
    return this.snapshot(record);
  }

  get(id: string): ApiJobRecord | null {
    const record = this.jobs.get(id);
    return record ? this.snapshot(record) : null;
  }

  /** Returns the normalized engine request for a queued/running job. */
  getPayload(id: string): Record<string, unknown> | null {
    return this.payloads.get(id) ?? null;
  }

  list(): ApiJobRecord[] {
    return Array.from(this.jobs.values())
      .sort((left, right) => right.createdAt - left.createdAt)
      .map((record) => this.snapshot(record));
  }

  counts(): {
    concurrency: number;
    running: number;
    queued: number;
    completed: number;
    failed: number;
    cancelled: number;
    total: number;
  } {
    let queued = 0;
    let completed = 0;
    let failed = 0;
    let cancelled = 0;
    for (const record of this.jobs.values()) {
      if (record.status === 'queued') queued += 1;
      else if (record.status === 'completed') completed += 1;
      else if (record.status === 'failed') failed += 1;
      else if (record.status === 'cancelled') cancelled += 1;
    }
    return {
      concurrency: this.options.concurrency,
      running: this.active.size,
      queued,
      completed,
      failed,
      cancelled,
      total: this.jobs.size,
    };
  }

  /**
   * Cancels a queued job immediately or asks a running job to stop gracefully.
   */
  cancel(id: string): { ok: true; job: ApiJobRecord } | { ok: false; status: number; error: string } {
    const record = this.jobs.get(id);
    if (!record) {
      return { ok: false, status: 404, error: `Job ${id} was not found.` };
    }
    if (isTerminalJobStatus(record.status)) {
      return {
        ok: false,
        status: 409,
        error: `Job ${id} already finished with status "${record.status}".`,
      };
    }

    if (record.status === 'queued') {
      record.status = 'cancelled';
      record.cancelRequested = true;
      record.completedAt = Date.now();
      record.updatedAt = Date.now();
      record.error = 'Job was cancelled while queued.';
      record.step = 'cancelled';
      this.payloads.delete(id);
      this.persist();
      return { ok: true, job: this.snapshot(record) };
    }

    record.cancelRequested = true;
    record.updatedAt = Date.now();
    this.persist();
    const active = this.active.get(id);
    if (active?.cancelHandler) {
      try {
        active.cancelHandler();
      } catch (error) {
        this.logger.warn(`Cancel handler for job ${id} failed.`, error);
      }
    }
    return { ok: true, job: this.snapshot(record) };
  }

  /**
   * Persists queue state before the process exits. Running jobs are handled by
   * the process cleanup in `shutdownDashboard` (child Remotion processes die).
   */
  shutdown(): void {
    this.shuttingDown = true;
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    for (const [id, active] of this.active) {
      active.record.cancelRequested = true;
      this.payloads.delete(id);
    }
    this.persist();
  }

  private startJob(record: ApiJobRecord): void {
    const payload = this.payloads.get(record.id);
    if (!payload) {
      this.applyUpdate(record, {
        status: 'failed',
        error: 'The queued job payload is missing. Submit the job again.',
        completedAt: Date.now(),
      });
      this.schedule();
      return;
    }

    const now = Date.now();
    record.status = 'running';
    record.startedAt = now;
    record.updatedAt = now;
    record.attempts += 1;
    record.cancelRequested = false;
    record.error = null;
    record.completedAt = null;
    record.progress = 0;
    record.step = 'starting';
    this.persist();

    const context = this.createContext(record);
    this.active.set(record.id, { record, cancelHandler: null });
    void this.execute(record, context, payload);
  }

  private createContext(record: ApiJobRecord): QueueRunnerContext {
    return {
      job: this.snapshot(record),
      update: (patch) => {
        this.applyUpdate(record, patch);
      },
      log: (step, level, message) => {
        const entry: ApiJobLogEntry = {
          at: Date.now(),
          step,
          level,
          message: this.sanitizeMessage(message),
        };
        record.logs.push(entry);
        if (record.logs.length > this.maxLogEntries) {
          record.logs.splice(0, record.logs.length - this.maxLogEntries);
        }
        record.logCount += 1;
        record.updatedAt = Date.now();
        if (record.step !== step && step) record.step = step;
        this.schedulePersist();
      },
      isCancelled: () => record.cancelRequested || record.status === 'cancelled',
      setRenderJobId: (renderJobId) => {
        record.renderJobId = renderJobId;
        this.schedulePersist();
      },
      onCancelRequested: (handler) => {
        const active = this.active.get(record.id);
        if (active) active.cancelHandler = handler;
      },
    };
  }

  private async execute(
    record: ApiJobRecord,
    context: QueueRunnerContext,
    payload: Record<string, unknown>,
  ): Promise<void> {
    try {
      await this.options.runner(context);
      if (record.status === 'running') {
        if (record.cancelRequested) {
          this.applyUpdate(record, {
            status: 'cancelled',
            error: record.error || 'Job was cancelled.',
            completedAt: Date.now(),
            step: 'cancelled',
          });
        } else {
          this.applyUpdate(record, {
            status: 'failed',
            error: 'The job finished without reporting a result.',
            completedAt: Date.now(),
          });
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (record.cancelRequested) {
        this.applyUpdate(record, {
          status: 'cancelled',
          error: record.error || message || 'Job was cancelled.',
          completedAt: Date.now(),
          step: 'cancelled',
        });
      } else {
        this.applyUpdate(record, {
          status: 'failed',
          error: message || 'Job failed.',
          completedAt: Date.now(),
        });
      }
    } finally {
      this.active.delete(record.id);
      this.payloads.delete(record.id);
      this.persist();
      this.schedule();
    }
  }

  private applyUpdate(record: ApiJobRecord, patch: Partial<ApiJobRecord>): void {
    Object.assign(record, patch);
    record.updatedAt = Date.now();
    if (typeof patch.progress === 'number') {
      record.progress = clampProgress(patch.progress);
    }
    if (patch.status && isTerminalJobStatus(patch.status)) {
      record.completedAt = record.completedAt ?? Date.now();
      record.etaSec = null;
      this.payloads.delete(record.id);
      this.persist();
      return;
    }
    this.schedulePersist();
  }

  private queuedRecords(): ApiJobRecord[] {
    return this.creationOrder
      .map((id) => this.jobs.get(id))
      .filter((record): record is ApiJobRecord => Boolean(record && record.status === 'queued'));
  }

  private trimHistory(): void {
    if (this.jobs.size <= MAX_RETAINED_JOBS) return;
    const removable = Array.from(this.jobs.values())
      .filter((record) => isTerminalJobStatus(record.status) && !this.active.has(record.id))
      .sort((left, right) => left.createdAt - right.createdAt);
    let overflow = this.jobs.size - MAX_RETAINED_JOBS;
    for (const record of removable) {
      if (overflow <= 0) break;
      this.jobs.delete(record.id);
      this.payloads.delete(record.id);
      const index = this.creationOrder.indexOf(record.id);
      if (index >= 0) this.creationOrder.splice(index, 1);
      overflow -= 1;
    }
  }

  private sanitizeMessage(message: string): string {
    const singleLine = String(message ?? '')
      .replace(/\s+/g, ' ')
      .trim();
    if (singleLine.length <= MAX_LOG_MESSAGE_LENGTH) return singleLine;
    return `${singleLine.slice(0, MAX_LOG_MESSAGE_LENGTH - 1)}…`;
  }

  private snapshot(record: ApiJobRecord): ApiJobRecord {
    return {
      ...record,
      logs: record.logs.map((entry) => ({ ...entry })),
      output: record.output ? { ...record.output } : null,
      request: { ...record.request },
    };
  }

  private schedulePersist(): void {
    if (this.persistTimer) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      this.persist();
    }, PERSIST_DEBOUNCE_MS);
    this.persistTimer.unref?.();
  }

  private hydrateRecord(raw: unknown): ApiJobRecord | null {
    if (!raw || typeof raw !== 'object') return null;
    const record = raw as Partial<ApiJobRecord>;
    if (typeof record.id !== 'string' || !record.id) return null;
    if (record.type !== 'generate' && record.type !== 'render') return null;
    const status: ApiJobStatus =
      record.status === 'queued' ||
      record.status === 'running' ||
      record.status === 'completed' ||
      record.status === 'failed' ||
      record.status === 'cancelled'
        ? record.status
        : 'failed';
    const createdAt = Number.isFinite(Number(record.createdAt))
      ? Number(record.createdAt)
      : Date.now();
    const logs = Array.isArray(record.logs)
      ? record.logs
          .filter((entry): entry is ApiJobLogEntry => Boolean(entry && typeof entry === 'object'))
          .slice(-this.maxLogEntries)
          .map((entry) => ({
            at: Number.isFinite(Number(entry.at)) ? Number(entry.at) : Date.now(),
            step: typeof entry.step === 'string' ? entry.step : null,
            level: (['info', 'success', 'warn', 'error'] as const).includes(entry.level)
              ? entry.level
              : 'info',
            message: this.sanitizeMessage(entry.message ?? ''),
          }))
      : [];
    const request = record.request && typeof record.request === 'object' ? record.request : {};
    return {
      id: record.id,
      type: record.type,
      status,
      title: typeof record.title === 'string' ? record.title : null,
      createdAt,
      startedAt: Number.isFinite(Number(record.startedAt)) ? Number(record.startedAt) : null,
      completedAt: Number.isFinite(Number(record.completedAt)) ? Number(record.completedAt) : null,
      updatedAt: Number.isFinite(Number(record.updatedAt)) ? Number(record.updatedAt) : createdAt,
      progress: clampProgress(record.progress),
      step: typeof record.step === 'string' ? record.step : null,
      etaSec: Number.isFinite(Number(record.etaSec)) ? Number(record.etaSec) : null,
      attempts: Number.isFinite(Number(record.attempts)) ? Number(record.attempts) : 0,
      cancelRequested: Boolean(record.cancelRequested),
      logs,
      logCount: Number.isFinite(Number(record.logCount)) ? Number(record.logCount) : logs.length,
      output:
        record.output && typeof record.output === 'object' && typeof record.output.file === 'string'
          ? {
              file: record.output.file,
              name: record.output.name ?? path.basename(record.output.file),
              url: record.output.url ?? '',
              sizeBytes:
                record.output.sizeBytes === null || record.output.sizeBytes === undefined
                  ? null
                  : Number(record.output.sizeBytes),
              mimeType: record.output.mimeType ?? 'video/mp4',
            }
          : null,
      error: typeof record.error === 'string' ? record.error : null,
      request: {
        charCount: request.charCount === undefined ? undefined : Number(request.charCount),
        sceneCount: request.sceneCount === undefined ? undefined : Number(request.sceneCount),
        aspectRatio: typeof request.aspectRatio === 'string' ? request.aspectRatio : undefined,
        fps: request.fps === undefined ? undefined : Number(request.fps),
      },
      renderJobId: typeof record.renderJobId === 'string' ? record.renderJobId : null,
    };
  }

  private persist(): void {
    const payloads: Record<string, Record<string, unknown>> = {};
    for (const [id, payload] of this.payloads) {
      const record = this.jobs.get(id);
      if (record && !isTerminalJobStatus(record.status)) payloads[id] = payload;
    }
    const store: PersistedStore = {
      version: 1,
      updatedAt: Date.now(),
      jobs: Array.from(this.jobs.values()).map((record) => this.snapshot(record)),
      payloads,
    };
    try {
      fs.mkdirSync(path.dirname(this.options.storeFile), { recursive: true });
      const tempPath = `${this.options.storeFile}.${process.pid}.tmp`;
      fs.writeFileSync(tempPath, `${JSON.stringify(store, null, 2)}\n`, 'utf8');
      fs.renameSync(tempPath, this.options.storeFile);
    } catch (error) {
      this.logger.error(`Failed to persist job queue to ${this.options.storeFile}.`, error);
    }
  }
}
