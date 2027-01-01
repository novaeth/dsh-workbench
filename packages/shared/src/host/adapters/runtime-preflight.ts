import { messageOf } from '../../contract/guards.js';
import type { RuntimeCheck } from './port-types.js';
import type { PreflightSnapshot, PreflightStep } from '../supply/install/preflight.js';
import { now } from '../runtime/time.js';

export type RuntimePreflightCheck = RuntimeCheck;

export interface RuntimePreflightOptions {
  readonly check?: (() => Promise<RuntimePreflightCheck>) | undefined;
  readonly label?: string | undefined;
  readonly log?: ((message: string) => void) | undefined;
}

export interface RuntimePreflight {
  run(options?: { readonly hard?: boolean; readonly only?: string }): Promise<void>;
  snapshot(): PreflightSnapshot;
}

export function createRuntimePreflight(options: RuntimePreflightOptions = {}): RuntimePreflight {
  const check = options.check;
  const label = options.label;
  const stepOf = (status: PreflightStep['status'], detail?: string): PreflightStep => ({
    id: 'runtime',
    ...(label === undefined || label === '' ? {} : { label }),
    status,
    ...(detail === undefined ? {} : { detail }),
  });
  let done = check === undefined;
  let snapshot: PreflightSnapshot = check === undefined
    ? { phase: 'ready', at: now(), steps: [] }
    : { phase: 'checking', at: now(), steps: [stepOf('pending')] };
  let current: Promise<void> | undefined;

  async function execute(): Promise<void> {
    if (check === undefined) {
      done = true;
      snapshot = { phase: 'ready', at: now(), steps: [] };
      return;
    }
    snapshot = { phase: 'checking', at: now(), steps: [stepOf('running')] };
    try {
      const result = await check();
      snapshot = result.ok
        ? { phase: 'ready', at: now(), steps: [stepOf('ok', result.detail)] }
        : {
            phase: 'failed',
            at: now(),
            steps: [stepOf('failed', result.detail)],
            failure: 'unknown',
            guidance: 'retry',
            error: result.detail,
          };
    } catch (error) {
      const detail = messageOf(error);
      options.log?.(`运行时检查抛错：${detail}`);
      snapshot = {
        phase: 'failed',
        at: now(),
        steps: [stepOf('failed', detail)],
        failure: 'unknown',
        guidance: 'retry',
        error: detail,
      };
    } finally {
      done = true;
      current = undefined;
    }
  }

  return {
    async run(runOptions = {}) {
      const only = runOptions.only;
      if (only !== undefined && only !== 'runtime') return;
      if (current !== undefined) return current;
      const force = runOptions.hard === true || only === 'runtime';
      if (done && !force) return;
      if (check === undefined) {
        done = true;
        snapshot = { phase: 'ready', at: now(), steps: [] };
        return;
      }
      current = execute();
      await current;
    },
    snapshot: () => snapshot,
  };
}
