import { join } from 'node:path';
import type { DshHostContext, DshToolDefinition, DshToolRegistry, DshToolRunContext } from '@dsh-workbench/shared/host';
import { adaptersOf, dshHome, hostSurface, readTokens, seamOf } from '@dsh-workbench/shared/host';
import {
  filesOf,
  findFileOf,
  kitTypeHintOf,
  namesIn,
  refusesEvery,
  renderNameText,
  renderSurfaceText,
  runSurfaceQuery,
  scopeOf,
  toolchainBinOf,
  TWO_FACE_ALL,
  wantsKit,
  wantsPrimitives,
  type SurfaceQuery,
} from '@/shared/api/host/diy-recon/diy-surface';
import {
  DEPS_NAMES,
  depDeclarationFiles,
  isDepName,
  renderDepText,
  renderDepsText,
  surfaceCoreRoot,
} from '@/shared/api/host/diy/diy-deps';
import { publicTypeOf, renderTypeText } from '@/shared/api/host/diy-recon/diy-types';
import { renderTokensText } from '@/shared/api/host/diy-recon/diy-tokens';
import { asRecord, asText, moduleDirsOf, OUTPUT, plainJson, workspaceOf } from './diy-context';
import { DIY_SURFACE_TOOL } from '../../unit';
import type { PanelsToolDescriptor } from '../tools/tool-descriptor';
import { panelsToolDefinitionOf } from '../tools/tool-registry-guard';

const MAX_SURFACE_NAMES = 8;

export interface PlatformFacts {
  readonly deployment: 'desktop' | 'web';
  readonly runtime: 'electron' | 'node';
  readonly profile: string;
  readonly capabilities: {
    readonly fileManager: string;
    readonly pageDebug: boolean;
    readonly recording: boolean;
    readonly browserWake: boolean;
    readonly selfUpdateCli: string;
    readonly safeMode: boolean;
    readonly moduleCommandSandbox: boolean;
  };
}

export function platformTextOf(facts: PlatformFacts): string {
  const { capabilities } = facts;
  return [
    `deployment: ${facts.deployment}（${facts.runtime}；profile ${facts.profile}）`,
    '运行平台能力（不返回 OS）：',
    `fileManager: ${capabilities.fileManager}`,
    `pageDebug: ${String(capabilities.pageDebug)}`,
    `recording: ${String(capabilities.recording)}`,
    `browserWake: ${String(capabilities.browserWake)}`,
    `selfUpdateCli: ${capabilities.selfUpdateCli}`,
    `safeMode: ${String(capabilities.safeMode)}`,
    `moduleCommandSandbox: ${String(capabilities.moduleCommandSandbox)}`,
    ...(capabilities.pageDebug
      ? []
      : ['页面调试 / 日志：不提供 —— Desktop 的页面工具只走带站点地址的 read=；调试与日志两族不存在。']),
  ].join('\n');
}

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
      const args = asRecord(raw);
      const scope = scopeOf(asText(args['scope']));
      const names = namesIn(asText(args['name']));
      const name = names[0] ?? '';
      const bucket = asText(args['bucket']);
      const all = args['all'] === true;
      if (names.length > 1 && scope !== 'platform') {
        const limited = names.slice(0, MAX_SURFACE_NAMES);
        const parts: Record<string, unknown>[] = [];
        for (const one of limited) parts.push(asRecord(await surfaceTool(ctx).execute({ ...args, name: one }, exec)));
        const text = parts.map((one) => asText(one['text'])).join('\n\n---\n\n');
        return plainJson({
          workspace: root,
          scope,
          name: names.join(','),
          names,
          bucket,
          all,
          file: null,
          from: 'multi',
          primitives: parts[0]?.['primitives'] ?? null,
          kit: parts[0]?.['kit'] ?? null,
          deps: parts[0]?.['deps'] ?? null,
          files: parts[0]?.['files'] ?? null,
          text:
            names.length > MAX_SURFACE_NAMES
              ? `${text}\n\n（只回了前 ${String(MAX_SURFACE_NAMES)} 个；其余分批查）`
              : text,
        });
      }
      if (scope === 'deps') {
        const coreRoot = surfaceCoreRoot();
        const type = name === '' || isDepName(name) ? null : publicTypeOf(name, coreRoot, []);
        const text =
          name === ''
            ? renderDepsText(coreRoot)
            : type !== null
              ? renderTypeText(type)
              : renderDepText(name, coreRoot);
        return plainJson({
          workspace: root,
          scope,
          name,
          bucket,
          all,
          deps: DEPS_NAMES,
          files: depDeclarationFiles(coreRoot),
          text,
        });
      }
      if (scope === 'platform') {
        const surface = hostSurface();
        return plainJson({
          workspace: root,
          scope,
          name,
          bucket,
          all,
          deployment: surface.deployment,
          runtime: surface.runtime,
          capabilities: surface.capabilities,
          text: platformTextOf(surface),
        });
      }
      if (scope === 'tokens' || name.startsWith('--')) {
        const profile = adaptersOf(ctx).modules.profileDirOf(ctx);
        const dirs = [profile ?? '', join(dshHome(), 'profiles'), root, ...moduleDirsOf(root)];
        const tokens = readTokens(dirs);
        const text = renderTokensText(tokens, { name, bucket, all, searched: dirs });
        return plainJson({
          workspace: root,
          scope: 'tokens',
          name,
          bucket,
          all,
          tokens: {
            dsw: tokens.dsw === null ? null : { version: tokens.dsw.version, file: tokens.dsw.file, count: tokens.dsw.entries.length },
            wb: tokens.wb === null ? null : { version: tokens.wb.version, file: tokens.wb.file, count: tokens.wb.entries.length },
          },
          text,
        });
      }
      if (name === '' && refusesEvery(scope, all, bucket !== '')) {
        return plainJson({
          workspace: root,
          scope,
          name,
          bucket,
          all,
          file: null,
          from: null,
          primitives: null,
          kit: null,
          text: TWO_FACE_ALL,
        });
      }
      const local =
        [root, ...moduleDirsOf(root)]
          .map((dir) => ({ dir, bin: toolchainBinOf(dir) }))
          .find((one) => one.bin !== null) ?? null;
      const bin = local?.bin ?? null;
      if (bin === null) {
        throw new Error(
          `当前工作区及其模块中都没有 dsh-wb-module（${join(root, 'node_modules')} 下不存在）。` +
            '在该目录执行一次 pnpm install 即可；workbench_diy_status 会说明停在哪一步',
        );
      }
      const seam = seamOf(ctx);
      if (seam === undefined) throw new Error('本机没有 shell 服务，无法读取组件清单');

      const workdir = local?.dir ?? root;
      const [primitives, kit] = await Promise.all([
        wantsPrimitives(scope) ? runSurfaceQuery(seam, bin, 'primitives', workdir) : Promise.resolve(undefined),
        wantsKit(scope) ? runSurfaceQuery(seam, bin, 'kit', workdir) : Promise.resolve(undefined),
      ]);
      const query: SurfaceQuery = {
        ...(primitives === undefined ? {} : { primitives }),
        ...(kit === undefined ? {} : { kit }),
      };
      const found = name === '' ? null : findFileOf(name, query);
      if (scope === 'all' && name !== '' && found === null && isDepName(name)) {
        const coreRoot = surfaceCoreRoot();
        return plainJson({
          workspace: root,
          scope,
          name,
          bucket,
          all,
          file: null,
          from: null,
          primitives: primitives ?? null,
          kit: kit ?? null,
          deps: DEPS_NAMES,
          files: depDeclarationFiles(coreRoot),
          text: renderDepText(name, coreRoot),
        });
      }
      if ((scope === 'all' || scope === 'kit') && name !== '' && found === null) {
        const fact = publicTypeOf(name, surfaceCoreRoot(), Object.values(filesOf(kit ?? {})));
        if (fact !== null) {
          return plainJson({
            workspace: root,
            scope,
            name,
            bucket,
            all,
            file: fact.path,
            from: 'type',
            primitives: primitives ?? null,
            kit: kit ?? null,
            text: renderTypeText(fact),
          });
        }
      }
      const kitFiles = Object.values(filesOf(kit ?? {}));
      const hint =
        found !== null && found.from === 'kit'
          ? kitTypeHintOf(found.file, name, surfaceCoreRoot(), kitFiles)
          : '';
      const text =
        name === ''
          ? renderSurfaceText(query, { scope, all, bucket })
          : renderNameText(name, found, query, hint);
      return plainJson({
        workspace: root,
        scope,
        name,
        bucket,
        all,
        file: found?.file ?? null,
        from: found?.from ?? null,
        primitives: primitives ?? null,
        kit: kit ?? null,
        text,
      });
    },
  },
];

export function surfaceTool(ctx: DshHostContext): DshToolDefinition {
  return panelsToolDefinitionOf(surfaceToolDescriptors[0] as PanelsToolDescriptor<SurfaceToolRuntime>, { ctx });
}

export function registerSurfaceTool(ctx: DshHostContext, tools: DshToolRegistry): readonly (() => void)[] {
  return [tools.register(surfaceTool(ctx))];
}
