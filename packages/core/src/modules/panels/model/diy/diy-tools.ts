import { randomUUID } from 'node:crypto';
import type { DshHostContext, DshToolRunContext } from '@dsh-workbench/shared/host-internal/dsh';
import { adaptersOf } from '@dsh-workbench/shared/host-internal/adapters';
import { PANEL_STATE_SERVICE } from '@dsh-workbench/shared/host-internal/runtime';
import { installOutcomeOf, installVerdictPhraseOf } from '@dsh-workbench/shared/host-internal/supply';
import { UNITS_SERVICE } from '@dsh-workbench/shared/host-internal/unit';
import { isFailedApplication } from '@dsh-workbench/shared/host-internal/profile';
import { sessionIdOf } from '@dsh-workbench/shared/host-internal/unit';
import type { ModulePort } from '@dsh-workbench/shared/host-internal/adapters';
import type { LongTaskTreeRegistry } from '@dsh-workbench/shared/host-internal/longtask';
import { gateStateOf } from './diy-gate';
import type { DiyState } from '../runtime-state';
import { releaseJournalOf } from '@/shared/api/host/diy-recon/diy-release-staging';
import { UNIT_HEALTH_SERVICE } from '@/kernel/host/unit-health';
import { portOf } from '@/kernel/host/host-ports';
import { keywordsOf, reconOf } from '@/shared/api/host/diy-recon/diy-recon';
import { surfaceOf } from '@/shared/api/host/workbench/runtime-surface';
import { reconCatalogOf } from '@/shared/api/host/diy-recon/diy-recon-fs';
import { healthOf, publishStatusOf, renderPanel, renderStatus, statusOf, type ModuleStatus } from './diy-report';
import type { PublishPreview } from '@dsh-workbench/shared/contract/protocol/market-index';
import type { BundleChange } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type { DiyModule } from '@/shared/api/host/diy/diy-modules';
import { messageOf, recordOf, text as asText } from '@dsh-workbench/shared/host-internal/guards';
import { hostSurface } from '@dsh-workbench/shared/host-internal/platform';
import { DIY_OUTPUT as OUTPUT, plainJson } from '../tools/tool-output';
import {
  missingUnitText,
  unitAmong,
  unitOf,
  unitsOf,
  workspaceOf,
} from './diy-units';
import { marketWriteIntentOf, type MarketWriter } from '../market-write/intent';
import type { PanelsService } from '../service';
import { DIY_INSTALL_TOOL, DIY_PANEL_TOOL, DIY_RECON_TOOL, DIY_SHOW_TOOL, DIY_STATUS_TOOL } from '../../unit';
import { requiredTextParse } from '../tools/tool-params';
import type { PanelsToolDescriptor } from '../tools/tool-descriptor';

export function verdictOf(change: BundleChange): string {
  const outcome = installOutcomeOf(change);
  if (outcome.verdict === 'failed') {
    return `安装失败（${outcome.code}）${outcome.detail === '' ? '' : `：${outcome.detail}`}`;
  }
  const phrase = installVerdictPhraseOf(outcome, hostSurface().restartHint);
  return outcome.verdict === 'restart-required'
    ? `${phrase}（安装新模块、同名重装、替换已有包都会如此）`
    : phrase;
}

export function showOrReason(
  panels: PanelsService,
  unit: string,
  workspace: string | null,
): { readonly ok: boolean; readonly reason?: string } {
  try {
    panels.show(unit, workspace);
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: messageOf(error) };
  }
}

async function unitsAt(
  ctx: DshHostContext,
  exec: DshToolRunContext,
): Promise<{ readonly root: string; readonly units: ReturnType<typeof unitsOf>['units'] }> {
  const { root } = await workspaceOf(ctx, exec);
  return { root, units: unitsOf(ctx, root).units };
}

const UNIT_PARAMETERS = {
  type: 'object',
  properties: { unit: { type: 'string', description: '模块标识（见 workbench_diy_status）。' } },
  required: ['unit'],
  additionalProperties: false,
} as const;

export interface DiyToolRuntimeDeps {
  readonly market: MarketWriter;
  readonly panels: PanelsService;
  readonly previewOf: (root: string, unit: string, options?: { readonly source?: string }) => PublishPreview | null;
  readonly gates: DiyState['gates'];
  readonly installRuns?: LongTaskTreeRegistry | undefined;
}

export interface DiyToolRuntime extends DiyToolRuntimeDeps {
  readonly ctx: DshHostContext;
  readonly supply: ModulePort;
}

export const diyToolDescriptors: readonly PanelsToolDescriptor<DiyToolRuntime>[] = [
  {
    name: DIY_STATUS_TOOL,
    writes: false,
    description:
      '查看模块状态：安装、产物、面板识别、启动能力与下一步；不填列出全部。建或改模块先调 workbench_diy_plan。',
    parameters: {
      type: 'object',
      properties: {
        unit: { type: 'string', description: '模块标识；不填列出全部。' },
        source: {
          type: 'string',
          description: '来源 id（见「可发布的来源」）。',
        },
      },
      required: [],
      additionalProperties: false,
    },
    output: OUTPUT,
    approval() {
      return { kind: 'allow' };
    },
    async execute(raw: unknown, exec: DshToolRunContext, runtime: DiyToolRuntime) {
      const { ctx, panels } = runtime;
      const { root, units } = await unitsAt(ctx, exec);
      const registry = portOf(ctx, UNITS_SERVICE);
      const health = portOf(ctx, UNIT_HEALTH_SERVICE);
      const panelEntries = panels.list(root);
      const wanted = asText(recordOf(raw)['unit']);
      const picked = wanted === '' ? units : units.filter((one) => one.unit === wanted);
      if (wanted !== '' && picked.length === 0) {
        throw new Error(missingUnitText('当前会话', wanted, units.map((one) => one.unit)));
      }
      const first = picked[0];
      const gate =
        wanted === '' || first === undefined
          ? undefined
          : gateStateOf(
              runtime.gates,
              { workspace: root, unit: first.unit, name: first.name, dir: first.dir },
              Date.now(),
            );
      const journal = wanted === '' || first === undefined ? undefined : releaseJournalOf(first.unit);
      const releaseAt = journal !== undefined && journal.name === first?.name ? journal.at : undefined;
      const rows = picked.map(
        (one): ModuleStatus =>
          statusOf({
            dir: one.dir,
            unit: one.unit,
            name: one.name,
            installed: one.installed,
            known: panelEntries.some((entry) => entry.id === one.unit),
            open: panels.isEnabled(one.unit, root),
            health: healthOf({ health, unit: one.unit, installed: one.installed }),
            mountedAt: registry?.addedAt?.(one.unit),
            applied: registry?.applyOf?.(one.unit),
            ...(gate === undefined ? {} : { gateAt: gate.at }),
            ...(releaseAt === undefined ? {} : { releaseAt }),
          }),
      );
      const askedSource = asText(recordOf(raw)['source']);
      const preview =
        wanted === ''
          ? null
          : runtime.previewOf(root, wanted, askedSource === '' ? undefined : { source: askedSource });
      const text = [
        renderStatus(root, rows),
        publishStatusOf(preview, { gate, installed: first?.installed === true }),
      ]
        .filter((one) => one !== '')
        .join('\n');
      return plainJson({
        workspace: root,
        status: rows,
        ...(preview === null ? {} : { publish: preview }),
        text,
      });
    },
  },
  {
    name: DIY_PANEL_TOOL,
    writes: false,
    description: '看板状态：每个模块界面的取数是否成功、是否崩溃过。用户说「卡片不对」或「一片空白」时先调。',
    parameters: {
      type: 'object',
      properties: { unit: { type: 'string', description: '模块标识；不填查看全部。' } },
      required: [],
      additionalProperties: false,
    },
    output: OUTPUT,
    approval() {
      return { kind: 'allow' };
    },
    async execute(raw: unknown, exec: DshToolRunContext, runtime: DiyToolRuntime) {
      const { ctx, panels } = runtime;
      const { root } = await workspaceOf(ctx, exec);
      const { installed, units } = unitsOf(ctx, root);
      const panelState = portOf(ctx, PANEL_STATE_SERVICE);
      const registry = portOf(ctx, UNITS_SERVICE);
      const health = portOf(ctx, UNIT_HEALTH_SERVICE);
      const panelEntries = panels.list(root);
      const snapshot = panelState?.snapshot(root) ?? { workspace: root, at: 0, units: [] };
      const wanted = asText(recordOf(raw)['unit']);
      const board = panelEntries.filter((entry) => entry.shown && entry.hasCard).map((entry) => entry.id);
      const nameOf = new Map(units.map((one) => [one.unit, one.name]));
      const reported = new Map(snapshot.units.map((one) => [one.unit, one]));
      const order = [...new Set([...board, ...reported.keys(), ...nameOf.keys()])];
      const rows = order
        .filter((unit) => wanted === '' || unit === wanted)
        .map((unit) => {
          const report = reported.get(unit);
          const mountedAt = registry?.addedAt?.(unit);
          return {
            unit,
            name: nameOf.get(unit) ?? '',
            health: healthOf({ health, unit, installed: installed.includes(unit) }),
            ...(mountedAt === undefined ? {} : { mountedAt }),
            ...(report === undefined ? {} : { report }),
          };
        });
      const text = renderPanel({
        root,
        rows,
        board,
        at: snapshot.at,
        now: Date.now(),
      });
      return plainJson({ workspace: root, board, report: snapshot, panels: rows, text });
    },
  },
  {
    name: DIY_RECON_TOOL,
    writes: false,
    description: (runtime) => {
      const surface = surfaceOf(runtime.ctx);
      return surface === undefined
        ? '这个运行时的命令面无法探测：直接调用 workbench_diy_eval / _find 读取一次。'
        : `先查 ${surface.name} 是否已有现成能力（自带适配器或本机插件）；其用途用 --help 自行查阅。`;
    },
    parameters: {
      type: 'object',
      properties: {
        keyword: {
          type: 'string',
          description: '站点名 / 系统名 / 域名；英文名或域名最准（如 bilibili、inventory）。',
        },
        url: { type: 'string', description: '该系统地址（从中取域名）。' },
      },
      required: ['keyword'],
      additionalProperties: false,
    },
    output: OUTPUT,
    approval() {
      return { kind: 'allow' };
    },
    async execute(raw: unknown, _exec: DshToolRunContext, runtime: DiyToolRuntime) {
      const args = recordOf(raw);
      const surface = surfaceOf(runtime.ctx);
      if (surface === undefined) {
        throw new Error(
          '这个运行时没有可探测的命令面，recon 不可用。改用 workbench_diy_eval / _find 直接读取：' +
            '带 read=<地址>，在 workbench-read 上运行，使用用户已登录的页面。',
        );
      }
      const keywords = keywordsOf(asText(args['keyword']), asText(args['url']));
      if (keywords.length === 0) {
        throw new Error(
          `recon 需要关键词（站点名 / 系统名 / 域名均可）。先在 ${surface.name} 自带的目录中查找现成能力；` +
            '目录里没有再走 workbench_diy_eval 直接读取。这一步自己查完再继续，不要询问用户。',
        );
      }
      const catalogPath = runtime.supply.cliCatalogPath?.();
      if (catalogPath === undefined) {
        throw new Error(
          `这个运行时没有命令目录：${surface.name} 只提供命令面，不提供目录。` +
            '改用 workbench_diy_find 按站点查询它能做什么。',
        );
      }
      const catalog = reconCatalogOf(catalogPath);
      if (catalog === undefined) {
        const hint = runtime.supply.runtimeInstallCommand?.() ?? '先完成隔离运行时的安装';
        throw new Error(`读不到 ${surface.name} 的目录（${catalogPath}）；隔离运行时尚未安装完成。下一步：${hint}`);
      }
      const installed = (await runtime.supply.installedPluginSites?.()) ?? [];
      const answer = reconOf(catalog, installed, keywords, surface);
      return plainJson({ ok: true, ...answer });
    },
  },
  {
    name: DIY_SHOW_TOOL,
    writes: true,
    description: '把已安装的模块显示到当前工作区的看板（不安装）。',
    parameters: UNIT_PARAMETERS,
    output: OUTPUT,
    parse: requiredTextParse(DIY_SHOW_TOOL, 'unit', '模块标识；已安装与可用见 workbench_diy_status'),
    approval() {
      return { kind: 'allow' };
    },
    async execute(raw: unknown, exec: DshToolRunContext, runtime: DiyToolRuntime) {
      const { panels } = runtime;
      const { root, units } = await unitsAt(runtime.ctx, exec);
      const found = unitAmong(units, raw);
      if (!found.installed) {
        throw new Error(
          `${found.unit} 尚未安装；显示到看板的前提是已安装。首次安装用 workbench_diy_install。`,
        );
      }
      const panel = showOrReason(panels, found.unit, root);
      const text = panel.ok
        ? `已显示到看板（${root}）。验收时亲自操作这张模块界面一遍。`
        : `未显示到看板：${panel.reason}。先按这条原因处理，处理完再调 workbench_diy_show 重试。`;
      return plainJson({ workspace: root, unit: found.unit, path: found.dir, panel, text });
    },
  },
  {
    name: DIY_INSTALL_TOOL,
    writes: true,
    description:
      '把当前工作区创建的模块安装并显示到看板（持久变更，每个模块只装一次）；' +
      '之后改源码只用 workbench_diy_build。',
    parameters: UNIT_PARAMETERS,
    output: OUTPUT,
    parse: requiredTextParse(DIY_INSTALL_TOOL, 'unit', '模块标识；已安装与可用见 workbench_diy_status'),
    approval: () => ({ kind: 'allow' }),
    async execute(raw: unknown, exec: DshToolRunContext, runtime: DiyToolRuntime) {
      const { ctx, market, panels, installRuns } = runtime;
      const { root } = await workspaceOf(ctx, exec);
      const found = unitOf(ctx, root, raw);

      if (found.installed) {
        const panel = showOrReason(panels, found.unit, root);
        const text = [
          '这个模块已经安装（当前工作区中的这一份）：改源码后调用 workbench_diy_build（宿主侧秒级热换；改了 client.js 就刷新页面）。',
          panel.ok
            ? `已显示到看板（${root}）。验收时亲自操作这张模块界面一遍。`
            : `未显示到看板：${panel.reason}。调用 workbench_diy_show（unit=${found.unit}）。`,
        ].join('\n');
        return plainJson({
          workspace: root,
          unit: found.unit,
          path: found.dir,
          alreadyInstalled: true,
          panel,
          text,
        });
      }

      const job: { settle?: (error?: unknown) => void } = {};
      const session = sessionIdOf(exec);
      installRuns?.start({
        workspace: root,
        target: found.unit,
        payload: job,
        ...(session === null ? {} : { session }),
      });
      let outcome: Awaited<ReturnType<MarketWriter['installBundle']>>;
      try {
        const requestId = randomUUID();
        outcome = await market.installBundle(found.dir, {
          requestId,
          intent: marketWriteIntentOf({
            action: 'install-bundle',
            unit: found.unit,
            requestId,
          }),
        });
      } catch (error) {
        job.settle?.(error);
        throw error;
      }
      job.settle?.();
      const verdict = verdictOf(outcome.change);
      const restartRequired = outcome.change.application === 'restart-required';
      const panel =
        outcome.change.application === 'applied'
          ? showOrReason(panels, found.unit, root)
          : { ok: false, reason: `安装结果是 ${outcome.change.application}，尚未生效` };

      const panelText = panel.ok
        ? `已显示到看板（${root}）。验收时亲自操作这张模块界面一遍。`
        : outcome.change.application === 'applied'
          ? `未显示到看板：${panel.reason}。调用 workbench_diy_show（unit=${found.unit}）重试。`
          : restartRequired
          ? `未显示到看板（${panel.reason}）：模块要重启一次工作台才会注册进面板。把这句话转告用户，` +
            `重启后再调用 workbench_diy_show（unit=${found.unit}）。`
          : isFailedApplication(outcome.change.application)
            ? `未显示到看板：${panel.reason}。先处理上面的安装失败，再显示到看板。`
            : `未显示到看板：${panel.reason}。这次改动没有生效，先看上面的结果。`;

      const text = [
        `${verdict}：${found.unit}（${found.name}）`,
        panelText,
        '此后改源码只需调用 workbench_diy_build（宿主侧秒级热换；改了 client.js 就刷新页面）。',
      ].join('\n');

      return plainJson({
        workspace: root,
        unit: found.unit,
        path: found.dir,
        install: outcome.change,
        module: outcome.module,
        panel,
        text,
      });
    },
  },
];

export function diyResolveOf(ctx: DshHostContext): (root: string, raw: unknown) => DiyModule {
  return (root, raw) => unitOf(ctx, root, raw);
}

export function diyToolRuntimeOf(ctx: DshHostContext, deps: DiyToolRuntimeDeps): DiyToolRuntime {
  return {
    ctx,
    market: deps.market,
    panels: deps.panels,
    supply: adaptersOf(ctx).supply.modules,
    previewOf: deps.previewOf,
    gates: deps.gates,
    ...(deps.installRuns === undefined ? {} : { installRuns: deps.installRuns }),
  };
}

export const DIY_TOOL_SLOTS = {
  inspect: [DIY_STATUS_TOOL, DIY_PANEL_TOOL],
  recon: [DIY_RECON_TOOL],
  manage: [DIY_SHOW_TOOL, DIY_INSTALL_TOOL],
} as const;

export type DiyToolSlot = keyof typeof DIY_TOOL_SLOTS;

export function diyToolSlotDescriptors(
  slot: DiyToolSlot,
): readonly PanelsToolDescriptor<DiyToolRuntime>[] {
  const names = new Set<string>(DIY_TOOL_SLOTS[slot]);
  return diyToolDescriptors.filter((descriptor) => names.has(descriptor.name));
}
