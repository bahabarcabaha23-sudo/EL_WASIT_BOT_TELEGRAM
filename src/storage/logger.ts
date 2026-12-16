export type LogLevel = 'info' | 'warn' | 'error';

export interface SafeLogEntry {
  readonly timestamp: number;
  readonly level: LogLevel;
  readonly scope: string;
  readonly message: string;
  readonly meta?: Record<string, unknown>;
}

const SENSITIVE_KEY_PATTERN =
  /session|authkey|password|passcode|phonecode|verificationcode|pin|cardcode|voucher|secret|apihash|token/i;

export function sanitizeLogMeta(value: unknown, depth = 0): unknown {
  if (depth > 4) {
    return '[TRUNCATED]';
  }

  if (value === null || value === undefined) {
    return value;
  }

  if (typeof value === 'string') {
    if (value.length > 240) {
      return `${value.slice(0, 60)}...[REDACTED_LONG_STRING]`;
    }
    return value;
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeLogMeta(item, depth + 1));
  }

  if (typeof value === 'object') {
    const result: Record<string, unknown> = {};
    for (const [key, entryValue] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        result[key] = '[REDACTED]';
      } else {
        result[key] = sanitizeLogMeta(entryValue, depth + 1);
      }
    }
    return result;
  }

  return '[UNSUPPORTED_TYPE]';
}

export class SafeLogger {
  private readonly entries: SafeLogEntry[] = [];
  private readonly maxEntries: number;

  constructor(maxEntries = 100) {
    this.maxEntries = maxEntries;
  }

  info(scope: string, message: string, meta?: Record<string, unknown>): void {
    this.record('info', scope, message, meta);
  }

  warn(scope: string, message: string, meta?: Record<string, unknown>): void {
    this.record('warn', scope, message, meta);
  }

  error(scope: string, message: string, meta?: Record<string, unknown>): void {
    this.record('error', scope, message, meta);
  }

  getEntries(): readonly SafeLogEntry[] {
    return [...this.entries];
  }

  clear(): void {
    this.entries.length = 0;
  }

  private record(
    level: LogLevel,
    scope: string,
    message: string,
    meta?: Record<string, unknown>,
  ): void {
    const sanitizedMeta = meta
      ? (sanitizeLogMeta(meta) as Record<string, unknown>)
      : undefined;

    if (this.entries.length >= this.maxEntries) {
      this.entries.shift();
    }

    this.entries.push({
      timestamp: Date.now(),
      level,
      scope,
      message,
      meta: sanitizedMeta,
    });
  }
}
