export const LOG_PREFIX = '[dsh-workbench]';

export function logLineOf(message: string): string {
  return `${LOG_PREFIX} ${message}`;
}

export interface HostLogSink {
  info?(message: string): void;
  warn?(message: string): void;
  error?(message: string): void;
}

export interface HostLogSource extends HostLogSink {
  logger?: HostLogSink | undefined;
}

export interface HostLog {
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
}

export function hostLogOf(source: HostLogSource | undefined): HostLog {
  const sink = source === undefined ? undefined : 'logger' in source ? source.logger : source;
  const write = (level: 'info' | 'warn' | 'error', message: string): void => {
    const push = sink?.[level];
    if (push !== undefined) push.call(sink, logLineOf(message));
  };
  return {
    info: (message) => write('info', message),
    warn: (message) => write('warn', message),
    error: (message) => write('error', message),
  };
}
