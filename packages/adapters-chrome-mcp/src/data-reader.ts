import { messageOf } from '@dsh-workbench/shared/host-internal/guards';
import type {
  DataCallOptions,
  DataFailure,
  DataReader,
  DataRequest,
  DataResult,
  PlanResults,
  RequestPlan,
} from '@dsh-workbench/shared';
import { allSame, planResultsOf, scriptOfPlan } from '@dsh-workbench/shared/host';
import { PLAN_ORIGIN_UNRESOLVED, planOriginMissingOf } from '@dsh-workbench/shared/host-internal/data';
import { CHROME_MCP_RUNTIME } from './runtime-port.js';

export interface McpDataReaderOptions {
  readonly call: (name: string, args: Readonly<Record<string, unknown>>) => Promise<unknown>;
}

function failure(message: string, detail?: string): DataFailure {
  return {
    ok: false,
    error: detail === undefined ? { code: 'invalid-request', message } : { code: 'invalid-request', message, detail },
  };
}

function unsupported(kind: string): DataFailure {
  return failure(`${CHROME_MCP_RUNTIME} 没有 ${kind} 通道`, `这个适配器只做浏览器读：DataRequest 用 kind: 'browser'。`);
}

export function createMcpDataReader(options: McpDataReaderOptions): DataReader {
  async function read<T = unknown>(request: DataRequest, _options?: DataCallOptions): Promise<DataResult<T>> {
    if (request.kind === 'browser') {
      try {
        if (request.url !== undefined && request.url !== '') {
          await options.call('browser_navigate', { url: request.url });
        }
        const value = await options.call('browser_evaluate', { script: request.script });
        return { ok: true, data: value as T };
      } catch (error) {
        return {
          ok: false,
          error: { code: 'browser', message: messageOf(error) },
        };
      }
    }
    if (request.kind === 'http') return unsupported('http');
    return unsupported('command');
  }

  return {
    read,
    async plan(request: RequestPlan, _options?: DataCallOptions): Promise<PlanResults> {
      if (request.steps.some((step) => step.response?.saveAs !== undefined)) {
        return allSame(request, {
          code: 'invalid-request',
          message: '这套适配器不支持保存附件：saveAs 只适用于默认集合',
        });
      }
      const failed = (error: unknown): PlanResults => {
        const one = failure(messageOf(error));
        return Object.fromEntries(request.steps.map((step) => [step.name, one]));
      };
      let script: string;
      try {
        script = scriptOfPlan(request);
      } catch (error) {
        return failed(error);
      }
      if (planOriginMissingOf(request)) return failed(new Error(PLAN_ORIGIN_UNRESOLVED));
      try {
        await options.call('browser_navigate', { url: request.origin });
        const value = await options.call('browser_evaluate', { script });
        return planResultsOf(value, request.steps.map((one) => one.name), {
          ...(request.loginUrl === undefined ? {} : { loginUrl: request.loginUrl }),
        });
      } catch (error) {
        return failed(error);
      }
    },
  };
}
