import type {
  DshHostContext,
  DshToolDefinition,
  DshToolRunContext,
} from '@dsh-workbench/shared/host-internal/base';
import { adaptersOf } from '@dsh-workbench/shared/host-internal/adapters';
import { seamOf } from '@dsh-workbench/shared/host-internal/seam';
import { hostRuntimeOf } from '@/shared/api/host/runtime/host-runtime';
import {
  surfaceAnswerOf,
  surfaceCallOf,
  type SurfaceAnswer,
  type SurfaceRuntime,
} from '@/shared/api/host/diy-recon/diy-surface';
import { workspaceOf } from './diy-units';
import { DIY_OUTPUT as OUTPUT, plainJson } from '../tools/tool-output';
import { DIY_SURFACE_TOOL } from '../../unit';
import type { PanelsToolDescriptor } from '../tools/tool-descriptor';
import { panelsToolDefinitionOf } from '../tools/tool-registry-guard';

const MAX_SURFACE_NAMES = 8;

export interface SurfaceToolRuntime {
  readonly ctx: DshHostContext;
}

export const surfaceToolDescriptors: readonly PanelsToolDescriptor<SurfaceToolRuntime>[] = [
  {
    name: DIY_SURFACE_TOOL,
    writes: false,
    description:
      '查工作台提供的 kit 组件、公开类型、原语、令牌、deps 与平台能力。写界面前按名字查组件声明与 JSDoc（props、默认值、边界），配色前查令牌（连浅深值），用 deps 前查成员。',
    parameters: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description:
            '组件名、公开类型名或 deps 成员（Card / ApprovalPlanData / seam）；--dsw- 开头返回令牌取值；可逗号或空白分隔多个。',
        },
        scope: { type: 'string', enum: ['kit', 'primitives', 'tokens', 'platform', 'deps'], description: '默认 kit 与 primitives。' },
        bucket: { type: 'string', description: '只列某个分组并全部展开（如 components）。' },
        all: { type: 'boolean', description: '列出全表；默认每组前 12 个。' },
      },
      additionalProperties: false,
    },
    output: OUTPUT,
    approval() {
      return { kind: 'allow' };
    },
    async execute(raw: unknown, exec: DshToolRunContext, runtime: SurfaceToolRuntime) {
      const { ctx } = runtime;
      const { root } = await workspaceOf(ctx, exec);
      const call = surfaceCallOf(raw);
      const queryRuntime: SurfaceRuntime = {
        root,
        seam: seamOf(ctx),
        profileDirOf: () => adaptersOf(ctx).supply.modules.profileDirOf(ctx),
        typeMemo: hostRuntimeOf(ctx).diyTypesMemo,
      };
      if (call.names.length > 1 && call.scope !== 'platform') {
        const limited = call.names.slice(0, MAX_SURFACE_NAMES);
        const parts: SurfaceAnswer[] = [];
        for (const one of limited) {
          parts.push(
            await surfaceAnswerOf({ scope: call.scope, name: one, bucket: call.bucket, all: call.all }, queryRuntime),
          );
        }
        const body = parts.map((one) => one.text).join('\n\n---\n\n');
        return plainJson({
          workspace: root,
          scope: call.scope,
          name: call.names.join(','),
          names: call.names,
          bucket: call.bucket,
          all: call.all,
          file: null,
          from: 'multi',
          primitives: parts[0]?.primitives ?? null,
          kit: parts[0]?.kit ?? null,
          deps: parts[0]?.deps ?? null,
          files: parts[0]?.files ?? null,
          text:
            call.names.length > MAX_SURFACE_NAMES
              ? `${body}\n\n（只回了前 ${String(MAX_SURFACE_NAMES)} 个；其余分批查）`
              : body,
        });
      }
      const answer = await surfaceAnswerOf(
        { scope: call.scope, name: call.names[0] ?? '', bucket: call.bucket, all: call.all },
        queryRuntime,
      );
      return plainJson({ workspace: root, ...answer });
    },
  },
];

export function surfaceTool(ctx: DshHostContext): DshToolDefinition {
  return panelsToolDefinitionOf(surfaceToolDescriptors[0] as PanelsToolDescriptor<SurfaceToolRuntime>, { ctx });
}

export function surfaceToolRuntimeOf(ctx: DshHostContext): SurfaceToolRuntime {
  return { ctx };
}