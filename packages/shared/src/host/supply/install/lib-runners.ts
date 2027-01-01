import type { LibNeed } from '../../../contract/needs.js';
import type { LibReader } from '../../../contract/readers/lib.js';
import type { LibRunner } from '../../../contract/readers/runner.js';
import { hostLogOf } from '../../../lib/log-line.js';

export type LibRuntimes = Readonly<Record<string, LibRunner>>;

interface Logger {
  warn?(message: string): void;
}

function runnerOf(runtimes: LibRuntimes, runtime: string): LibRunner | undefined {
  return runtimes[runtime];
}

function setterNameOf(runtime: string): string {
  return `set${runtime.charAt(0).toUpperCase()}${runtime.slice(1)}Runner`;
}


export function withLibRunners(
  libs: LibReader,
  runtimes: LibRuntimes,
  logger?: Logger,
): LibReader {
  const warned = new Set<string>();
  const warnOnce = (key: string, message: string): void => {
    if (warned.has(key)) return;
    warned.add(key);
    hostLogOf(logger).warn(message);
  };
  return {
    async load<T = unknown>(need: LibNeed, entry: string): Promise<T> {
      const module = await libs.load<T>(need, entry);
      for (const runtime of need.runs ?? []) {
        const runner = runnerOf(runtimes, runtime);
        if (runner === undefined) {
          warnOnce(
            `${need.name}:${runtime}:unsupported`,
            `${need.name} 声明了自己会跑 ${runtime}，但工作台没有这个执行器 —— 它会按自己的方式找`,
          );
          continue;
        }
        const setter =
          typeof module === 'object' && module !== null
            ? (module as Record<string, unknown>)[setterNameOf(runtime)]
            : undefined;
        if (typeof setter !== 'function') {
          warnOnce(
            `${need.name}:${entry}:${runtime}:missing`,
            `${need.name} 声明了自己会跑 ${runtime}，但当前版本没有 ${setterNameOf(runtime)} —— 它会按 PATH 找`,
          );
          continue;
        }
        (setter as (runner: LibRunner) => void).call(module, runner);
      }
      return module;
    },
  };
}
