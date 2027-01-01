import type { DshHostContext, DshToolRunContext } from '@dsh-workbench/shared/host-internal/dsh';
import { productWrite, seamOf } from '@dsh-workbench/shared/host-internal/seam';
import { plainLine } from '../diy-browser/diy-browser';
import { cliCommandOf } from '@dsh-workbench/shared/host-internal/runtime';
import { recordOf } from '@dsh-workbench/shared/host-internal/guards';
import { DIY_OUTPUT as OUTPUT, plainJson } from '../tools/tool-output';
import { asNumber } from '../tools/tool-params';
import { text as asText } from '@dsh-workbench/shared/host-internal/guards';
import { objectSchemaOf } from '../tools/tool-registry-guard';
import { surfaceOf } from '@/shared/api/host/workbench/runtime-surface';
import { jsonOf } from '../diy-browser/browser-result';
import { DIY_SPEC_TOOL } from '../../unit';
import type { PanelsToolDescriptor } from '../tools/tool-descriptor';

export const SPEC_TIMEOUT_MS = 20000;

export function specArgvOf(command: string): readonly string[] {
  const parts = command
    .trim()
    .replace(/\//g, ' ')
    .split(/\s+/)
    .filter((one) => one !== '');
  if (parts.length !== 2) return [];
  return [parts[0] ?? '', parts[1] ?? '', '--help', '-f', 'json'];
}

export interface SpecToolRuntime {
  readonly ctx: DshHostContext;
}

export const specToolDescriptors: readonly PanelsToolDescriptor<SpecToolRuntime>[] = [
  {
    name: DIY_SPEC_TOOL,
    writes: false,
    description: (runtime) =>
      `查询${surfaceOf(runtime.ctx)?.name ?? '运行时'}命令规格（入参 / 出参 / access / 预览档）：返回 \`--help -f json\` 原始输出，内置与插件命令都可查。`,
    parameters: objectSchemaOf(
      {
        command: { type: 'string', description: '站点名与命令名两个词（如 `inventory publish` 或 `inventory/publish`）。' },
        timeoutMs: { type: 'number', description: '毫秒；默认 20000。' },
      },
      { required: ['command'], additionalProperties: false },
    ),
    output: OUTPUT,
    approval() {
      return { kind: 'allow' };
    },
    async execute(raw: unknown, _exec: DshToolRunContext, runtime: SpecToolRuntime) {
      const { ctx } = runtime;
      const args = recordOf(raw);
      const argv = specArgvOf(asText(args['command']));
      if (argv.length === 0) {
        throw new Error('需要一条命令：站点与命令名两个词，例 `inventory publish`（`inventory/publish` 也接受）。');
      }
      const seam = seamOf(ctx);
      if (seam === undefined) throw new Error('本机没有 shell 服务，无法查询命令规格');
      const asked = asNumber(args['timeoutMs']);
      const timeoutMs = asked !== undefined && asked > 0 ? asked : SPEC_TIMEOUT_MS;
      const result = await seam.run({
        command: (surfaceOf(ctx)?.background ?? plainLine)(cliCommandOf(ctx), argv),
        intent: productWrite(),
        timeoutMs,
      });
      const spec = jsonOf(result.stdout);
      return plainJson({
        ok: result.exitCode === 0 && !result.timedOut,
        exitCode: result.exitCode,
        timedOut: result.timedOut,
        truncated: result.truncated,
        stdout: result.stdout.trim(),
        stderr: result.stderr.trim(),
        ...(spec === undefined ? {} : { spec }),
      });
    },
  },
];

export function specToolRuntimeOf(ctx: DshHostContext): SpecToolRuntime {
  return { ctx };
}
