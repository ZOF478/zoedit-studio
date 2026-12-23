import crypto from 'node:crypto';
import fs from 'node:fs';
import type { Application, NextFunction, Request, Response } from 'express';
import type { ApiConfig } from './config';
import type { ApiLogger } from './logger';
import { publicJobView, type StudioApiService } from './service';
import { normalizeJobId } from './validation';

function timingSafeEqualText(left: string, right: string): boolean {
  const leftDigest = crypto.createHash('sha256').update(left).digest();
  const rightDigest = crypto.createHash('sha256').update(right).digest();
  return crypto.timingSafeEqual(leftDigest, rightDigest);
}

/**
 * Optional bearer-token auth. When `API_KEY` is empty every request is allowed,
 * which keeps local/SSH-tunnel usage of the dashboard unchanged.
 */
export function createBearerAuthMiddleware(apiKey: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!apiKey) {
      next();
      return;
    }
    const header = (req.header('authorization') || '').trim();
    const match = /^Bearer\s+(.+)$/i.exec(header);
    const provided = (match?.[1] || req.header('x-api-key') || '').trim();
    if (!provided || !timingSafeEqualText(provided, apiKey)) {
      res.setHeader('WWW-Authenticate', 'Bearer realm="zoedit-studio"');
      res.status(401).json({
        error: 'Unauthorized. Send "Authorization: Bearer <API_KEY>".',
      });
      return;
    }
    next();
  };
}

export interface ApiRouteDependencies {
  app: Application;
  service: StudioApiService;
  config: ApiConfig;
  logger: ApiLogger;
}

export function registerApiV1Routes(deps: ApiRouteDependencies): void {
  const { app, service, config, logger } = deps;
  const requireAuth = createBearerAuthMiddleware(config.apiKey);

  app.get('/api/v1/health', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(service.health());
  });

  app.post('/api/v1/jobs', requireAuth, (req: Request, res: Response) => {
    const outcome = service.submitJob(req.body);
    if (!outcome.ok) {
      res.status(outcome.status).json({ error: outcome.error });
      return;
    }
    const job = outcome.job;
    res.status(202).json({
      jobId: job.id,
      status: job.status,
      type: job.type,
      createdAt: job.createdAt,
      links: {
        self: `/api/v1/jobs/${job.id}`,
        cancel: `/api/v1/jobs/${job.id}/cancel`,
        output: `/api/v1/jobs/${job.id}/output`,
      },
    });
  });

  app.get('/api/v1/jobs/:id', requireAuth, (req: Request, res: Response) => {
    const jobId = normalizeJobId(req.params.id);
    if (!jobId) {
      res.status(400).json({ error: 'Invalid job id.' });
      return;
    }
    const job = service.getJob(jobId);
    if (!job) {
      res.status(404).json({ error: `Job ${jobId} was not found.` });
      return;
    }
    res.json(publicJobView(job));
  });

  app.post('/api/v1/jobs/:id/cancel', requireAuth, (req: Request, res: Response) => {
    const jobId = normalizeJobId(req.params.id);
    if (!jobId) {
      res.status(400).json({ error: 'Invalid job id.' });
      return;
    }
    const outcome = service.cancelJob(jobId);
    if (!outcome.ok) {
      res.status(outcome.status).json({ error: outcome.error });
      return;
    }
    res.json({
      jobId: outcome.job.id,
      status: outcome.job.status,
      cancelRequested: outcome.job.cancelRequested,
      message: outcome.job.cancelRequested
        ? 'Cancellation requested. The job will stop after its current step.'
        : 'Job cancelled.',
    });
  });

  app.get('/api/v1/jobs/:id/output', requireAuth, (req: Request, res: Response) => {
    const jobId = normalizeJobId(req.params.id);
    if (!jobId) {
      res.status(400).json({ error: 'Invalid job id.' });
      return;
    }
    const job = service.getJob(jobId);
    if (!job) {
      res.status(404).json({ error: `Job ${jobId} was not found.` });
      return;
    }
    if (job.status !== 'completed' || !job.output) {
      res.status(409).json({
        error: `Job output is not ready (status: ${job.status}).`,
      });
      return;
    }
    const filePath = service.resolveOutputPath(job);
    if (!filePath) {
      res.status(403).json({ error: 'Output path is outside the allowed output directory.' });
      return;
    }
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: 'The rendered output file is missing on disk.' });
      return;
    }
    const wantsDownload = req.query.download === '1' || req.query.download === 'true';
    if (wantsDownload) {
      res.download(filePath, job.output.name);
      return;
    }
    res.sendFile(filePath);
  });

  app.get('/api/v1/projects', requireAuth, (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(service.listProjects());
  });

  app.get('/api/v1/assets', requireAuth, (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(service.listAssets());
  });

  app.use('/api/v1', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'Unknown API route. See docs/API_AND_MCP.md.' });
  });

  app.use('/api/v1', (error: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(error);
      return;
    }
    const statusCandidate = Number((error as { status?: number; statusCode?: number })?.status ??
      (error as { statusCode?: number })?.statusCode);
    const status =
      Number.isInteger(statusCandidate) && statusCandidate >= 400 && statusCandidate < 600
        ? statusCandidate
        : 500;
    const message =
      status === 400
        ? 'Invalid JSON request body.'
        : error instanceof Error
          ? error.message
          : 'Unexpected API error.';
    if (status >= 500) logger.error('Unhandled API error.', error);
    res.status(status).json({ error: message });
  });
}
