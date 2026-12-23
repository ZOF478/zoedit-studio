import type { ApiLogLevel } from './config';

const LEVEL_WEIGHT: Record<ApiLogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

export interface ApiLogger {
  readonly level: ApiLogLevel;
  debug(message: string, ...args: unknown[]): void;
  info(message: string, ...args: unknown[]): void;
  warn(message: string, ...args: unknown[]): void;
  error(message: string, ...args: unknown[]): void;
}

/**
 * Minimal leveled logger for the API/MCP layer. Writes to stdout/stderr so the
 * output lands in the systemd journal or Docker logs without extra wiring.
 */
export function createApiLogger(level: ApiLogLevel = 'info', scope = 'api'): ApiLogger {
  const threshold = LEVEL_WEIGHT[level] ?? LEVEL_WEIGHT.info;

  const write = (
    entryLevel: ApiLogLevel,
    sink: (...args: unknown[]) => void,
    message: string,
    args: unknown[],
  ) => {
    if (LEVEL_WEIGHT[entryLevel] < threshold) return;
    sink(`[${scope}:${entryLevel}] ${message}`, ...args);
  };

  return {
    level,
    debug: (message, ...args) => write('debug', console.log, message, args),
    info: (message, ...args) => write('info', console.log, message, args),
    warn: (message, ...args) => write('warn', console.warn, message, args),
    error: (message, ...args) => write('error', console.error, message, args),
  };
}

export const silentLogger: ApiLogger = {
  level: 'error',
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};
