// Shared contracts between the Zoedit Studio core (`dashboard/server.ts`) and the
// REST API / MCP layer. Keeping the core behind this interface is what lets the
// dashboard, the REST API and MCP all execute the exact same pipeline code.

export type ApiJobType = 'generate' | 'render';
export type ApiJobStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
export type ApiLogEntryLevel = 'info' | 'success' | 'warn' | 'error';
export type ApiStepStatus = 'pending' | 'active' | 'completed' | 'error';

export interface ApiJobOutput {
  file: string;
  name: string;
  url: string;
  sizeBytes: number | null;
  mimeType: string;
}

export interface ApiJobLogEntry {
  at: number;
  step: string | null;
  level: ApiLogEntryLevel;
  message: string;
}

export interface ApiJobRequestSummary {
  charCount?: number;
  sceneCount?: number;
  aspectRatio?: string;
  fps?: number;
}

export interface ApiJobRecord {
  id: string;
  type: ApiJobType;
  status: ApiJobStatus;
  title: string | null;
  createdAt: number;
  startedAt: number | null;
  completedAt: number | null;
  updatedAt: number;
  progress: number;
  step: string | null;
  etaSec: number | null;
  attempts: number;
  cancelRequested: boolean;
  logs: ApiJobLogEntry[];
  logCount: number;
  output: ApiJobOutput | null;
  error: string | null;
  request: ApiJobRequestSummary;
  renderJobId: string | null;
}

export interface StudioStepHooks {
  onStep(step: string, status: ApiStepStatus, progress: number): void;
  onLog(step: string, level: ApiLogEntryLevel, message: string): void;
  onEvent(name: string, payload: Record<string, unknown>): void;
  onComplete(): void;
}

export interface StudioJobHooks extends StudioStepHooks {
  isCancelled(): boolean;
  onRenderJobCreated(renderJobId: string): void;
}

export interface StudioJobResult {
  status: 'completed' | 'failed' | 'cancelled';
  error: string | null;
  title: string | null;
  output: { file: string; name: string; sizeBytes: number | null } | null;
}

export interface StudioProjectSummary {
  topic: string;
  sceneCount: number;
  aspectRatio: string;
  fps: number;
  updatedAt: number;
  voiceoverEnabled: boolean;
  scenes: Array<{
    index: number;
    id: string;
    title: string;
    durationSec: number;
    generatedComponent: string | null;
  }>;
}

export interface StudioRenderSummary {
  name: string;
  title: string | null;
  sizeBytes: number;
  modifiedAt: number;
  url: string;
  hasProjectState: boolean;
  downloadName?: string;
}

export interface StudioProjectsPayload {
  current: StudioProjectSummary | null;
  renders: StudioRenderSummary[];
}

export interface StudioAssetsPayload {
  userAssets: Array<{
    id: string;
    filename: string;
    originalName: string;
    mimeType: string;
    size: number;
    role: string;
    note: string;
    url: string;
    createdAt: number;
  }>;
  sfx: { catalog: string[]; files: string[] };
  audio: { count: number; files: string[] };
  icons: {
    libraries: Array<{ name: string; version: string; description: string }>;
    sceneImportableCount: number;
  };
  mapDatasets: Array<{ id: string; filename: string; format: string; featureCount: number }>;
}

export interface StudioCore {
  /** Validates a normalized job request with the exact same builders used by the dashboard. */
  validateJobRequest(
    type: ApiJobType,
    body: Record<string, unknown>,
  ): { ok: true } | { ok: false; status: number; error: string };
  /** Expands `project: 'current'` render requests from the saved project state. */
  expandCurrentProject(body: Record<string, unknown>): Record<string, unknown> | null;
  /** Builds the real RenderJob, waits for the single-slot lock and runs the shared pipeline. */
  executeJob(
    type: ApiJobType,
    body: Record<string, unknown>,
    hooks: StudioJobHooks,
  ): Promise<StudioJobResult>;
  /** Gracefully cancels a running render/export owned by the core. */
  cancelJobExecution(renderJobId: string, reason: string): boolean;
  listProjects(): StudioProjectsPayload;
  listAssets(): StudioAssetsPayload;
}
