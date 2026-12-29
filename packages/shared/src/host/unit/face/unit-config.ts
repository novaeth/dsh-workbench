import type { DiagRecorder } from '../../runtime/diag/diag-records.js';

const CORRUPT_DIR = '.corrupt';


export interface UnitConfigStore {
  read(name: string): unknown | null;
  write(name: string, value: unknown): void;
  remove(name: string): void;
}


export interface UnitConfigOptions<T> {
  readonly store: UnitConfigStore;
  readonly file: string;
  readonly fallback: T;
  readonly normalize: (raw: unknown) => T;
  readonly logger?: { warn?(message: string): void } | undefined;
  readonly diag?: DiagRecorder | undefined;
}


export interface UnitConfig<T> {
  read(): T;
  write(payload: unknown): T;
  reset(): void;
}


export function createUnitConfig<T>({
  store,
  file,
  fallback,
  normalize,
  logger,
  diag,
}: UnitConfigOptions<T>): UnitConfig<T> {
  let broken = false;
  let raw: unknown = null;
  const noteBroken = (kept: unknown, reason: string): void => {
    if (broken) return;
    broken = true;
    raw = kept;
    logger?.warn?.(
      `[dsh-workbench] ${file} 读不出来（${reason}）：这次先按默认值处理；下一次写入会把它备份到 ${CORRUPT_DIR}/，不会直接盖掉`,
    );
    diag?.once(`config-corrupt:${file}`, {
      code: 'CONFIG_CORRUPT',
      level: 'error',
      detail: { path: file, reason },
    });
  };
  return {
    read() {
      const kept = store.read(file);
      if (kept === null) return fallback;
      try {
        return normalize(kept);
      } catch (error) {
        noteBroken(kept, error instanceof Error ? error.message : String(error));
        return fallback;
      }
    },
    write(payload) {
      const value = normalize(payload);
      if (broken) {
        try {
          store.write(`${CORRUPT_DIR}/${file}.${new Date().toISOString().replace(/[:.]/g, '-')}`, raw);
        } catch (error) {
          throw new Error(
            `这份配置读不出来，备份也失败，为了不弄丢它没有覆盖：${file}（${error instanceof Error ? error.message : String(error)}）`,
            { cause: error },
          );
        }
        broken = false;
      }
      store.write(file, value);
      return value;
    },
    reset() {
      broken = false;
      store.remove(file);
    },
  };
}
