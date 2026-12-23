import type { Application } from 'express';
import type { ApiConfig } from './config';
import type { ApiLogger } from './logger';
import { registerMcpRoutes } from './mcpHttp';
import { createBearerAuthMiddleware, registerApiV1Routes } from './routes';
import { createLocalStudioClient, StudioApiService } from './service';
import type { StudioCore } from './types';

export interface StudioApiRuntimeOptions {
  app: Application;
  core: StudioCore;
  config: ApiConfig;
  logger: ApiLogger;
  version: string;
}

export interface StudioApiRuntime {
  service: StudioApiService;
  shutdown(): void;
}

/**
 * Wires the shared core into the REST API (`/api/v1`) and the MCP server
 * (`/mcp`, `/mcp/sse`). Called by `dashboard/server.ts` inside `startServer()`.
 */
export function createStudioApiRuntime(options: StudioApiRuntimeOptions): StudioApiRuntime {
  const { app, core, config, logger, version } = options;
  const service = new StudioApiService(core, config, logger, version);

  registerApiV1Routes({ app, service, config, logger });
  registerMcpRoutes({
    app,
    client: createLocalStudioClient(service),
    config,
    logger,
    requireAuth: createBearerAuthMiddleware(config.apiKey),
    version,
  });

  service.start();

  let shutDown = false;
  return {
    service,
    shutdown: () => {
      if (shutDown) return;
      shutDown = true;
      logger.info('Stopping API job queue and persisting state...');
      service.shutdown();
    },
  };
}
