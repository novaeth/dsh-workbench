import type { DshHostContext, DshToolRunContext } from '@dsh-workbench/shared/host-internal/base';
import { DIY_OUTPUT as OUTPUT, plainJson } from '../tools/tool-output';
import { pageAt } from '../diy-browser/diy-page';
import { actBrowser, actErrorOf } from '../diy-browser/diy-browser-act';
import { DIY_LOGS_READ_TOOL, DIY_LOGS_STOP_TOOL, DIY_LOGS_WATCH_TOOL } from '../../unit';
import type { PanelsToolDescriptor } from '../tools/tool-descriptor';
import {
  LOGS_ARM_SCRIPT,
  LOGS_CAP,
  LOGS_READ_DESCRIPTION,
  LOGS_READ_SCRIPT,
  LOGS_SHOW,
  LOGS_STOP_DESCRIPTION,
  LOGS_STOP_SCRIPT,
  LOGS_WATCH_DESCRIPTION,
  logsArmReadOf,
  logsReadOf,
  logsStopReadOf,
  renderLogs,
} from './diy-page-script-protocol';

const sessionProp = { type: 'string', description: '会话名；默认 workbench。' };
const schema = {
  type: 'object',
  properties: { session: sessionProp },
  additionalProperties: false,
};

async function runLog(
  ctx: DshHostContext,
  exec: DshToolRunContext,
  raw: unknown,
  script: string,
) {
  const page = await pageAt(ctx, exec, raw, { requireUnit: false, requireWorkbench: false });
  const step = await actBrowser(page.wire, page.session, { op: { kind: 'eval', script } });
  return { page, step };
}

export interface LogToolRuntime {
  readonly ctx: DshHostContext;
}

type LogRun = Awaited<ReturnType<typeof runLog>>;

function logToolOf(
  name: string,
  description: string,
  script: string,
  fieldsOf: (run: LogRun, error: string) => Record<string, unknown>,
): PanelsToolDescriptor<LogToolRuntime> {
  return {
    name,
    writes: false,
    description,
    parameters: schema,
    output: OUTPUT,
    approval() {
      return { kind: 'allow' };
    },
    async execute(raw: unknown, exec: DshToolRunContext, runtime: LogToolRuntime) {
      const run = await runLog(runtime.ctx, exec, raw, script);
      const error = actErrorOf(run.step);
      return plainJson({
        workspace: run.page.root,
        ok: run.step.ok && error === '',
        ...fieldsOf(run, error),
      });
    },
  };
}

export const logToolDescriptors: readonly PanelsToolDescriptor<LogToolRuntime>[] = [
  logToolOf(DIY_LOGS_WATCH_TOOL, LOGS_WATCH_DESCRIPTION, LOGS_ARM_SCRIPT, ({ step }, error) => {
    const armed = logsArmReadOf(step.payload);
    const hooked = armed.hooked;
    const text =
      error !== ''
        ? `监听失败：${error}`
        : hooked === 0
          ? `钩子已在监听（已收集 ${String(armed.size)} 条）。执行要观察的操作后用 ${DIY_LOGS_READ_TOOL} 读取。`
          : `已开始监听（安装 ${String(hooked)} 个钩子，最多 ${String(LOGS_CAP)} 条）：执行要观察的操作，` +
            `然后用 ${DIY_LOGS_READ_TOOL} 读取；读完用 ${DIY_LOGS_STOP_TOOL} 卸载。`;
    return { hooked, cap: LOGS_CAP, text };
  }),
  logToolOf(DIY_LOGS_READ_TOOL, LOGS_READ_DESCRIPTION, LOGS_READ_SCRIPT, ({ step }, error) => {
    const read = logsReadOf(step.payload);
    const text = error !== '' ? `读不到：${error}` : renderLogs(read);
    return { seen: read.seen, lines: read.lines.slice(-LOGS_SHOW), text };
  }),
  logToolOf(DIY_LOGS_STOP_TOOL, LOGS_STOP_DESCRIPTION, LOGS_STOP_SCRIPT, ({ step }, error) => {
    const stopped = logsStopReadOf(step.payload);
    const unhooked = stopped.unhooked ?? 0;
    const text =
      error !== ''
        ? `卸载失败：${error}`
        : `已结束：卸载 ${String(unhooked)} 个钩子、清空 ${String(stopped.dropped)} 条记录。`;
    return { unhooked, dropped: stopped.dropped, text };
  }),
];

export function logToolRuntimeOf(ctx: DshHostContext): LogToolRuntime {
  return { ctx };
}
