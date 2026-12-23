import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { StudioApiError, type StudioApiClient } from './client';

const MAX_TOOL_LOG_LINES = 6;

function textResult(payload: unknown, isError = false) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(payload) }],
    ...(isError ? { isError: true } : {}),
  };
}

function errorMessage(error: unknown): string {
  if (error instanceof StudioApiError) return error.message;
  if (error instanceof Error) return error.message;
  return String(error);
}

/**
 * Builds the Zoedit Studio MCP server with the shared tool set.
 * The same tool definitions are served:
 *  - in-process over Streamable HTTP / SSE at `/mcp` and `/mcp/sse`
 *  - from `dashboard/api/mcpStdio.ts` for local stdio clients
 */
export function buildStudioMcpServer(
  client: StudioApiClient,
  options: { version: string },
): McpServer {
  const server = new McpServer(
    { name: 'zoedit-studio', version: options.version },
    {
      instructions:
        'Zoedit Studio renders AI-directed short-form videos with Remotion. ' +
        'Use create_video to start a generation/render job, then poll get_job_status until it completes. ' +
        'Rendering is slow and queued, so never block waiting for completion inside one call.',
    },
  );

  const run = async (toolName: string, handler: () => Promise<unknown>) => {
    try {
      return textResult(await handler());
    } catch (error) {
      return textResult({ error: errorMessage(error), tool: toolName }, true);
    }
  };

  server.registerTool(
    'create_video',
    {
      title: 'Create video',
      description:
        'Queue a video generation job (script/prompt -> AI-coded Remotion scenes -> MP4) or a render job when pre-built scenes are provided. Returns immediately with a jobId.',
      inputSchema: {
        prompt: z
          .string()
          .min(1)
          .max(24_000)
          .optional()
          .describe('Main video prompt / topic used to generate the script and scenes.'),
        script: z
          .string()
          .max(24_000)
          .optional()
          .describe('Alias for prompt; treated as the approved voiceover script when provided.'),
        aspectRatio: z
          .enum(['9:16', '16:9', '1:1'])
          .optional()
          .describe('Output aspect ratio.'),
        fps: z.union([z.literal(30), z.literal(60)]).optional().describe('Frames per second.'),
        targetDuration: z
          .union([z.string(), z.number()])
          .optional()
          .describe('Target duration such as "30", "60" or "auto".'),
        voiceover: z.boolean().optional().describe('Enable AI voiceover narration.'),
        sfx: z.boolean().optional().describe('Enable sound effects.'),
        captions: z.boolean().optional().describe('Enable animated captions (requires voiceover).'),
        scenes: z
          .array(z.record(z.string(), z.unknown()))
          .optional()
          .describe('Pre-built scene payloads. When present the job type becomes "render".'),
        options: z
          .record(z.string(), z.unknown())
          .optional()
          .describe(
            'Advanced export options forwarded to the dashboard pipeline (brandKit, voiceId, captionColors, userAssets, tweakInstruction, ...).',
          ),
      },
    },
    async (args) =>
      run('create_video', async () => {
        const effectivePrompt = (args.prompt ?? args.script ?? '').trim();
        const hasScenes = Array.isArray(args.scenes) && args.scenes.length > 0;
        if (!effectivePrompt && !hasScenes) {
          throw new Error('Provide "prompt" (or "script") or a non-empty "scenes" array.');
        }

        const payload: Record<string, unknown> = {
          ...(args.options ?? {}),
          type: hasScenes ? 'render' : 'generate',
        };
        if (effectivePrompt) payload.prompt = effectivePrompt;
        if (args.script) payload.voiceoverScript = args.script;
        if (hasScenes) payload.scenes = args.scenes;
        if (
          args.aspectRatio !== undefined ||
          args.fps !== undefined ||
          args.targetDuration !== undefined
        ) {
          payload.format = {
            aspectRatio: args.aspectRatio,
            fps: args.fps,
            targetDuration: args.targetDuration,
          };
        }
        if (args.voiceover !== undefined) payload.voiceoverEnabled = args.voiceover;
        if (args.sfx !== undefined) payload.sfxEnabled = args.sfx;
        if (args.captions !== undefined) payload.captionsEnabled = args.captions;

        const submitted = await client.submitJob(payload);
        return {
          jobId: submitted.jobId,
          status: submitted.status,
          type: submitted.type,
          next: `Call get_job_status with jobId "${submitted.jobId}" to follow progress.`,
        };
      }),
  );

  server.registerTool(
    'get_job_status',
    {
      title: 'Get job status',
      description:
        'Return a concise status summary for a job: status, progress, current step, ETA, output file, error and the last few log lines.',
      inputSchema: {
        jobId: z.string().min(8).max(64).describe('Job id returned by create_video or render_project.'),
      },
    },
    async (args) =>
      run('get_job_status', async () => {
        const job = await client.getJob(args.jobId.trim());
        return {
          jobId: job.id,
          type: job.type,
          status: job.status,
          progress: job.progress,
          step: job.step,
          etaSec: job.etaSec,
          title: job.title,
          cancelRequested: job.cancelRequested,
          error: job.error,
          output: job.output
            ? {
                file: job.output.file,
                name: job.output.name,
                url: job.output.url,
                sizeBytes: job.output.sizeBytes,
              }
            : null,
          logs: job.logs.slice(-MAX_TOOL_LOG_LINES).map((entry) => ({
            level: entry.level,
            step: entry.step,
            message: entry.message,
          })),
        };
      }),
  );

  server.registerTool(
    'cancel_job',
    {
      title: 'Cancel job',
      description:
        'Cancel a queued or running job. Queued jobs stop immediately; running renders stop after the current step and clean up child processes.',
      inputSchema: {
        jobId: z.string().min(8).max(64).describe('Job id to cancel.'),
      },
    },
    async (args) =>
      run('cancel_job', async () => {
        const result = await client.cancelJob(args.jobId.trim());
        return {
          jobId: result.jobId,
          status: result.status,
          cancelRequested: result.cancelRequested,
        };
      }),
  );

  server.registerTool(
    'list_projects',
    {
      title: 'List projects',
      description:
        'List the saved current project (topic, scene count, scene titles) and previously rendered videos.',
    },
    async () =>
      run('list_projects', async () => {
        const projects = await client.listProjects();
        return {
          current: projects.current
            ? {
                topic: projects.current.topic,
                sceneCount: projects.current.sceneCount,
                aspectRatio: projects.current.aspectRatio,
                fps: projects.current.fps,
                voiceoverEnabled: projects.current.voiceoverEnabled,
                updatedAt: projects.current.updatedAt,
                scenes: projects.current.scenes.slice(0, 20),
              }
            : null,
          renderCount: projects.renders.length,
          renders: projects.renders.slice(0, 25),
        };
      }),
  );

  server.registerTool(
    'list_assets',
    {
      title: 'List assets',
      description:
        'List uploaded user assets, installed icon libraries, SFX catalog files, generated audio and local map datasets.',
    },
    async () =>
      run('list_assets', async () => {
        const assets = await client.listAssets();
        return {
          userAssets: assets.userAssets.map((asset) => ({
            id: asset.id,
            filename: asset.filename,
            originalName: asset.originalName,
            role: asset.role,
            note: asset.note,
            url: asset.url,
          })),
          icons: assets.icons,
          sfx: {
            catalog: assets.sfx.catalog,
            fileCount: assets.sfx.files.length,
            files: assets.sfx.files.slice(0, 60),
          },
          audio: {
            count: assets.audio.count,
            files: assets.audio.files.slice(0, 30),
          },
          mapDatasets: assets.mapDatasets,
        };
      }),
  );

  server.registerTool(
    'render_project',
    {
      title: 'Render current project',
      description:
        'Queue a render of the currently saved project using the exact dashboard render pipeline. Optionally override aspect ratio, fps or duration.',
      inputSchema: {
        aspectRatio: z.enum(['9:16', '16:9', '1:1']).optional().describe('Override the saved aspect ratio.'),
        fps: z.union([z.literal(30), z.literal(60)]).optional().describe('Override the saved fps.'),
        targetDuration: z
          .union([z.string(), z.number()])
          .optional()
          .describe('Override the visual duration target.'),
        options: z
          .record(z.string(), z.unknown())
          .optional()
          .describe('Extra dashboard render options forwarded as-is.'),
      },
    },
    async (args) =>
      run('render_project', async () => {
        const submitted = await client.renderProject({
          aspectRatio: args.aspectRatio,
          fps: args.fps,
          targetDuration: args.targetDuration,
          options: args.options,
        });
        return {
          jobId: submitted.jobId,
          status: submitted.status,
          type: submitted.type,
          next: `Call get_job_status with jobId "${submitted.jobId}" to follow progress.`,
        };
      }),
  );

  return server;
}

/** Exposed for smoke tests and documentation. */
export const STUDIO_MCP_TOOL_NAMES = [
  'create_video',
  'get_job_status',
  'cancel_job',
  'list_projects',
  'list_assets',
  'render_project',
] as const;
