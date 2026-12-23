import type { Application, NextFunction, Request, Response } from 'express';
import { SSEServerTransport } from '@modelcontextprotocol/sdk/server/sse.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { StudioApiClient } from './client';
import type { ApiConfig } from './config';
import type { ApiLogger } from './logger';
import { buildStudioMcpServer } from './mcpTools';

interface SseSession {
  transport: SSEServerTransport;
  close: () => void;
}

/**
 * Mounts the MCP server on the existing Express app:
 *  - `POST /mcp`          Streamable HTTP (stateless, one transport per request)
 *  - `GET  /mcp/sse`      legacy HTTP+SSE stream
 *  - `POST /mcp/messages` legacy SSE message endpoint
 */
export function registerMcpRoutes(options: {
  app: Application;
  client: StudioApiClient;
  config: ApiConfig;
  logger: ApiLogger;
  requireAuth: (req: Request, res: Response, next: NextFunction) => void;
  version: string;
}): void {
  const { app, client, config, logger, requireAuth, version } = options;
  if (!config.mcpEnabled) {
    logger.info('MCP server is disabled (ZOEDIT_MCP=0).');
    return;
  }

  const sseSessions = new Map<string, SseSession>();

  app.post('/mcp', requireAuth, async (req: Request, res: Response) => {
    const server = buildStudioMcpServer(client, { version });
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });
    res.on('close', () => {
      void transport.close().catch(() => undefined);
      void server.close().catch(() => undefined);
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (error) {
      logger.error('Streamable HTTP MCP request failed.', error);
      if (!res.headersSent) {
        res.status(500).json({ error: 'MCP request failed.' });
      }
    }
  });

  app.get('/mcp/sse', requireAuth, async (req: Request, res: Response) => {
    const transport = new SSEServerTransport('/mcp/messages', res);
    const server = buildStudioMcpServer(client, { version });
    const sessionId = transport.sessionId;
    const close = () => {
      sseSessions.delete(sessionId);
      void server.close().catch(() => undefined);
    };
    sseSessions.set(sessionId, { transport, close });
    res.on('close', close);
    try {
      await server.connect(transport);
      logger.info(`MCP SSE client connected (session ${sessionId.slice(0, 8)}).`);
    } catch (error) {
      logger.error('MCP SSE connection failed.', error);
      close();
      if (!res.headersSent) {
        res.status(500).json({ error: 'Could not open the MCP SSE stream.' });
      }
    }
  });

  app.post('/mcp/messages', requireAuth, async (req: Request, res: Response) => {
    const sessionId = typeof req.query.sessionId === 'string' ? req.query.sessionId : '';
    const session = sessionId ? sseSessions.get(sessionId) : undefined;
    if (!session) {
      res.status(404).json({
        error: 'Unknown MCP SSE session. Open GET /mcp/sse first and pass its sessionId.',
      });
      return;
    }
    try {
      await session.transport.handlePostMessage(req, res, req.body);
    } catch (error) {
      logger.error('MCP SSE message failed.', error);
      if (!res.headersSent) {
        res.status(500).json({ error: 'MCP message failed.' });
      }
    }
  });

  app.all('/mcp', requireAuth, (_req: Request, res: Response) => {
    res.setHeader('Allow', 'POST');
    res.status(405).json({
      error:
        'Use POST /mcp for Streamable HTTP, or GET /mcp/sse for the legacy SSE transport.',
    });
  });

  app.use('/mcp', (error: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(error);
      return;
    }
    const statusCandidate = Number((error as { status?: number })?.status);
    const status =
      Number.isInteger(statusCandidate) && statusCandidate >= 400 && statusCandidate < 600
        ? statusCandidate
        : 500;
    if (status >= 500) logger.error('Unhandled MCP error.', error);
    res.status(status).json({
      error: status === 400 ? 'Invalid JSON request body.' : 'MCP request failed.',
    });
  });

  logger.info('MCP server mounted: POST /mcp (Streamable HTTP) · GET /mcp/sse (legacy SSE).');
}
