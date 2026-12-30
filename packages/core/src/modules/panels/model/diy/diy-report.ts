import { join } from 'node:path';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc.js';

dayjs.extend(utc);
import type { PanelUnitReport } from '@dsh-workbench/shared/host-internal/unit';
import type { PublishPreview } from '@dsh-workbench/shared/contract/protocol/market-index';
import type { GateState } from './diy-gate';

import type { UnitApplyRecord } from '@/kernel/host/unit-registry';
import type { UnitHealth } from '@/kernel/host/unit-health';
import { moduleBuildFacts } from '@/shared/api/host/diy/diy-facts';
import { publishCoordinateOf } from '../publish/publish-request';
import { publishGapsOf } from '@/shared/api/host/publish/publish-readiness';
import {
  shapeOf,
  syncStateOf,
  toolchainOf,
  type DiyModule,
  type SyncState,
  type Toolchain,
  type WorkspaceShape,
} from '@/shared/api/host/diy/diy-modules';
import { sourceCapabilitiesOf } from '@dsh-workbench/shared/host-internal/base';
import { workbenchRoot } from '@dsh-workbench/shared/host-internal/data';
import { runningVersionOf } from '@dsh-workbench/shared/host-internal/runtime';

export const SYNC_STALE_MINUTES = 15;

export const SYNC_STALE_MS = SYNC_STALE_MINUTES * 60_000;

function fixText(): string {
  return `   修复方法：在工坊目录中运行一次 pnpm install（${join(workbenchRoot(), 'diy')}）。若仍失败，删除该目录后重启工作台（骨架会自动重建；\`packages/\` 下已创建的模块需先保留或另存）。`;
}

function syncingStillRunning(at: string, now: number, windowMs: number): boolean {
  const started = dayjs(at).valueOf();
  if (!Number.isFinite(started)) return true;
  return now - started <= windowMs;
}

function toolchainGap(toolchain: Toolchain | undefined, shellVersion: string): string | undefined {
  if (toolchain === undefined) return undefined;
  const parts: readonly (readonly [string, string])[] = [
    ['core', toolchain.core],
    ['module-tools', toolchain.moduleTools],
    ['shared', toolchain.shared],
  ];
  const gaps = parts.filter((one) => one[1] !== shellVersion);
  return gaps.length === 0 ? undefined : gaps.map((one) => `${one[0]} ${one[1]}`).join(' / ');
}

export function syncNotice(input: {
  readonly sync: SyncState | undefined;
  readonly shellVersion: string | undefined;
  readonly toolchain: Toolchain | undefined;
  readonly now?: number;
  readonly windowMs?: number;
}): string | undefined {
  const { sync, shellVersion, toolchain } = input;
  const now = input.now ?? Date.now();
  const windowMs = input.windowMs ?? SYNC_STALE_MS;
  if (shellVersion === undefined) return undefined;
  const gap = toolchainGap(toolchain, shellVersion);
  if (toolchain !== undefined && gap === undefined) return undefined;
  const about = sync !== undefined && sync.version === shellVersion ? sync : undefined;
  if (about === undefined && gap === undefined) return undefined;
  const where = gap === undefined ? '工坊中读不到那三个包的版本' : `工坊中 ${gap}`;
  if (about !== undefined && about.state === 'failed') {
    return [
      `工坊工具链仍为上一代（${where}；工作台已是 ${shellVersion}）：${about.reason ?? '(未提供原因)'}`,
      fixText(),
    ].join('\n');
  }
  if (about !== undefined && about.state === 'syncing') {
    if (syncingStillRunning(about.at, now, windowMs)) {
      return `工坊工具链正在后台同步到 ${shellVersion}。同步期间按上一代版本运行，无需等待。`;
    }
    return [
      `工坊工具链上次同步未完成（记录停在 ${about.at}，已超过 ${String(Math.round(windowMs / 60_000))} 分钟）：` +
        `${where}；工作台已是 ${shellVersion}。`,
      fixText(),
    ].join('\n');
  }
  if (gap === undefined) return undefined;
  return (
    `工坊工具链仍为上一代（工坊中 ${gap}，工作台 ${shellVersion}）。` +
    `下一轮工作台启动时会同步到 ${shellVersion}；若持续如此，查看工坊的 seed.log（${join(workbenchRoot(), 'seed.log')}）。`
  );
}

export interface SuiteHealth {
  readonly state: 'ok' | 'failed' | 'absent';
  readonly reason?: string;
}

export function healthOf(options: {
  readonly health: UnitHealth | undefined;
  readonly unit: string;
  readonly installed: boolean;
}): SuiteHealth {
  const { health, unit, installed } = options;
  const refused = health?.refusalOf(unit);
  if (refused !== undefined) return { state: 'failed', reason: refused.reasons.join('；') };
  const failed = health?.failureOf(unit);
  if (failed !== undefined) return { state: 'failed', reason: failed };
  if (health?.declaredOf(unit) === true) return { state: 'ok' };
  return {
    state: 'absent',
    reason: installed ? '工作台尚未读取它的声明；新安装的模块需要重启一次工作台' : '尚未安装',
  };
}

function healthText(health: SuiteHealth): string {
  if (health.state === 'ok') return '正常';
  if (health.state === 'failed') return `失败（${health.reason ?? '（未提供原因）'}）`;
  return `尚未就绪（${health.reason ?? '状态未知'}）`;
}

export function ageText(at: number, now: number): string {
  const seconds = Math.max(0, Math.round((now - at) / 1000));
  if (seconds < 10) return '刚刚';
  if (seconds < 60) return `${String(seconds)} 秒前`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${String(minutes)} 分钟前`;
  return `${String(Math.round(minutes / 60))} 小时前`;
}

export function stampOf(at: number): string {
  return `${dayjs(at).utc().format('HH:mm:ss')}Z`;
}

export function readText(read: PanelUnitReport['cards'][number], now: number): string {
  const when = `${stampOf(read.at)} · ${ageText(read.at, now)}`;
  if (read.phase === 'ready') return `${read.route} 已读取（${when}）`;
  if (read.phase === 'loading') return `${read.route} 正在读取（${when}）`;
  if (read.phase === 'idle') return `${read.route} 未在取数（${when}）`;
  const code = read.error?.code ?? 'unknown';
  const message = read.error?.message ?? '';
  return `${read.route} 读取失败（${code}）${message === '' ? '' : `：${message}`}（${when}）`;
}

export function renderPanel(options: {
  readonly root: string;
  readonly rows: readonly {
    readonly unit: string;
    readonly name: string;
    readonly health: SuiteHealth;
    readonly report?: PanelUnitReport;
  }[];
  readonly board: readonly string[];
  readonly at: number;
  readonly now: number;
}): string {
  const { root, rows, board, at, now } = options;
  const head = `工作区：${root}`;
  const note =
    at === 0
      ? '\n还没有面板运行态上报（面板没有取数或渲染记录）。请用户刷新一次页面后重调 workbench_diy_panel；仍无上报再按「面板未启用模块界面」查。'
      : `\n面板上有 ${String(board.length)} 个模块界面；运行态来自用户页面（最后一次上报 ${stampOf(at)}，${ageText(at, now)}）`;
  const body = rows.map((row) => {
    const title = `—— ${row.unit}${row.name === '' ? '' : `（${row.name}）`} · ${healthText(row.health)}`;
    const report = row.report;
    if (report === undefined) {
      return [title, `   未上报：请用户刷新一次页面后重调 workbench_diy_panel`].join('\n');
    }
    const reads = report.cards.slice(0, 6).map((one) => `   数据 · ${readText(one, now)}`);
    const more = report.cards.length > 6 ? [`   数据 · …还有 ${String(report.cards.length - 6)} 条`] : [];
    const crash =
      report.crash === undefined
        ? '   未发生崩溃'
        : `   发生过崩溃：${report.crash.reason}（${stampOf(report.crash.at)}，共 ${String(report.crash.count)} 次）`;
    return [title, ...reads, ...more, crash].join('\n');
  });
  return body.length === 0 ? `${head}${note}` : `${head}${note}\n${body.join('\n')}`;
}

export interface ModuleStatus {
  readonly unit: string;
  readonly name: string;
  readonly dir: string;
  readonly installed: boolean;
  readonly known: boolean;
  readonly open: boolean;
  readonly artifacts: readonly { readonly path: string; readonly at: string | null }[];
  readonly stale: boolean;
  readonly outside: boolean;
  readonly health: SuiteHealth;
  readonly applied?: UnitApplyRecord | undefined;
  readonly next: string;
}

function applyReasonText(reason: string): string {
  if (reason === 'host-module') return '它由 dsh 本身加载，不是可替换的插件';
  if (reason === 'unmanaged-plugin') return '它由不在加载清单里的插件提供';
  if (reason === 'module-comparison') return '已安装的版本与正在运行的相同';
  return reason;
}

function applyText(applied: UnitApplyRecord | undefined): string | undefined {
  if (applied === undefined) return undefined;
  if (applied.state === 'applied') return `已生效（${stampOf(applied.at)}）`;
  if (applied.state === 'pending') return `未生效（${applyReasonText(applied.reason ?? '原因不明')}，${stampOf(applied.at)}）`;
  return `无法热换（${applied.reason ?? '原因不明'}）`;
}

export function statusOf(options: {
  readonly dir: string;
  readonly unit: string;
  readonly name: string;
  readonly installed: boolean;
  readonly known: boolean;
  readonly open: boolean;
  readonly health: SuiteHealth;
  readonly mountedAt?: number | undefined;
  readonly applied?: UnitApplyRecord | undefined;
  readonly gateAt?: number | undefined;
  readonly releaseAt?: number | undefined;
}): ModuleStatus {
  const { dir, unit, name, installed, known, open, health, applied } = options;
  const facts = moduleBuildFacts(dir);
  const mountedAt = options.mountedAt;
  const applyAt = applied?.at;
  const liveAt =
    mountedAt === undefined
      ? undefined
      : applyAt === undefined
        ? mountedAt
        : Math.max(mountedAt, applyAt);
  const newerThanRun =
    liveAt !== undefined &&
    facts.artifacts.some((one) => {
      const at = one.at === null ? Number.NaN : Date.parse(one.at);
      return Number.isFinite(at) && at > liveAt;
    });
  const newestArtifactAt = facts.artifacts.reduce((newest, one) => {
    const at = one.at === null ? Number.NaN : Date.parse(one.at);
    return Number.isFinite(at) && at > newest ? at : newest;
  }, Number.NEGATIVE_INFINITY);
  const rebuiltByGate =
    options.gateAt !== undefined && Number.isFinite(newestArtifactAt) && options.gateAt >= newestArtifactAt;
  const rebuiltByRelease =
    options.releaseAt !== undefined && Number.isFinite(newestArtifactAt) && options.releaseAt >= newestArtifactAt;

  const next =
    health.state === 'failed'
      ? `它启动失败：${health.reason ?? '（未提供原因）'}。先修复该问题（修改模块源码后调用 workbench_diy_build；` +
      '若修改了 package.json / cordis.patch.yml，需要重启工作台）。不要重新安装'
      : !installed
        ? '安装：workbench_diy_install（首次）'
        : !known
          ? '面板尚未识别该模块。重启一次工作台（新安装的模块需要重启后才注册到面板），然后再调用 workbench_diy_show'
          : !open
            ? '显示到看板：workbench_diy_show（仅显示，不重新安装）'
            : facts.outside
              ? '这个模块不在当前工作区，无法比较源码与产物；在它自己的仓库中执行 build，构建完成后会自动生效'
              : !facts.builtAll
              ? '尚未构建：workbench_diy_build'
              : facts.stale
                ? '源码比产物新：workbench_diy_build（宿主侧秒级热换；修改 client.js 后刷新页面）'
                : applied?.state === 'pending'
                  ? `这次构建没有生效：${applyReasonText(applied.reason ?? '原因不明')}。需要重启工作台；构建成功不等于已经生效`
                  : applied?.state === 'unavailable'
                    ? `这台 dsh 无法热换模块（${applied.reason ?? '原因不明'}）：修改后需要重启工作台`
                    : newerThanRun
                      ? rebuiltByRelease
                        ? '产物是发布时重新构建的（那一趟只发布、不热换）：界面刷新后即为新产物；要把宿主侧也换成新产物，用 workbench_diy_build'
                        : rebuiltByGate
                        ? '产物是自动检查时重新构建的（那一趟不推送）：界面刷新后即为新产物；要把宿主侧也换成新产物，用 workbench_diy_build'
                        : '产物比正在运行的模块新，但工作台没收到这次构建的推送：构建输出最后一行应有推送记录；没有就再调一次 workbench_diy_build'
                      : '均已生效：修改源码后调用 workbench_diy_build（宿主侧秒级热换；修改 client.js 后刷新页面），无需再次安装';

  return {
    unit,
    name,
    dir,
    installed,
    known,
    open,
    artifacts: facts.artifacts,
    stale: facts.stale,
    outside: facts.outside,
    ...(mountedAt === undefined ? {} : { mountedAt }),
    ...(applied === undefined ? {} : { applied }),
    health,
    next,
  };
}
export function renderStatus(
  root: string,
  lines: readonly ModuleStatus[],
  options: { readonly shellVersion?: string } = {},
): string {
  const sync = syncStateOf(root);
  const notice =
    sync === undefined
      ? undefined
      : syncNotice({
          sync,
          shellVersion: options.shellVersion ?? runningVersionOf(import.meta.url),
          toolchain: toolchainOf(root),
        });
  if (lines.length === 0) {
    const list = renderList(root, [], shapeOf(root));
    return notice === undefined ? list : `${notice}\n${list}`;
  }
  const block = lines.map((one) => {
    const head = `—— ${one.unit}（${one.name}）`;
    const facts =
      `   安装：${one.installed ? '已安装' : '未安装'} · 面板已识别：${one.known ? '是' : '否'}` +
      ` · 面板已启用：${one.open ? '是' : '否'}`;
    const appliedText = applyText(one.applied);
    const artifacts =
      one.outside
        ? `   产物：不在本工作区，无法判定` + (appliedText === undefined ? '' : ` · 最近一次推送：${appliedText}`)
        : one.artifacts.length === 0
        ? '   产物：无'
        : `   产物：${one.artifacts
            .map((item) => `${item.path}${item.at === null ? '（缺）' : ` ${item.at.slice(11, 19)}Z`}`)
            .join(' · ')}` + ` · 源码比产物新：${one.stale ? '是' : '否'}` +
      (appliedText === undefined ? '' : ` · 最近一次推送：${appliedText}`);
    return [head, facts, `   启动：${healthText(one.health)}`, artifacts, `   下一步：${one.next}`].join('\n');
  });
  const head = notice === undefined ? `工作区：${root}` : `工作区：${root}\n${notice}`;
  return `${head}\n${block.join('\n')}`;
}

function timeOf(ms: number): string {
  return `${new Date(ms).toISOString().slice(11, 19)}Z`;
}

function destinationOf(preview: PublishPreview): string {
  if (preview.sourcesProblem === 'unreadable') {
    return '发布出口：读不到模块来源配置（market-index/sources.json）';
  }
  const market = preview.market;
  if (market !== undefined) {
    return `发布出口：市场索引 ${market.url}${market.ref === undefined ? '' : `（${market.ref}）`}`;
  }
  const known =
    preview.sources?.filter(
      (one) => sourceCapabilitiesOf({ kind: 'git', policy: one.policy }).publishable,
    ) ?? [];
  const knownText = known.map((one) => one.id).join('、');
  const problem = preview.sourceProblem;
  if (problem !== undefined) {
    return problem.reason === 'missing'
      ? `发布出口：没有这个模块来源（${problem.id}）；可发布的：${knownText || '（空）'}`
      : `发布出口：来源 ${problem.id} 只能读取；可发布的：${knownText || '（空）'}`;
  }
  if (preview.registry !== undefined) {
    return `发布出口：团队源 ${preview.registry}（package.json 的 publishConfig.registry）`;
  }
  if (known.length > 0) {
    return `发布出口：未定 —— 当前选中的来源不能发布；可发布的：${knownText}`;
  }
  return '发布出口：安装包（当前环境没有可发布的模块来源，模块也未声明 publishConfig.registry）';
}

function versionHintOf(preview: PublishPreview): string {
  const latest = preview.latestPublished ?? preview.market?.latestPublished;
  const next = preview.nextVersion ?? preview.market?.nextVersion;
  if (latest !== undefined) {
    return `版本：自己定 —— patch / minor / major 以 ${latest}（已发布最高版本）与 ${preview.version}（模块当前版本）中较高者为基线升一档，或写一个高于 ${latest}、且不低于 ${preview.version} 的绝对版本${next === undefined ? '' : `，例如 ${next}`}；预发布也按 SemVer 比较`;
  }
  return `版本：自己定 —— patch / minor / major 从 ${preview.version}（模块当前版本）升一档，或写一个不低于 ${preview.version} 的绝对版本；package.json 现在是 ${preview.version}`;
}

function coordinateOf(preview: PublishPreview): string {
  if (preview.sourcesProblem === 'unreadable') return '坐标：先修复模块来源配置，再按 status 重看出口';
  const coordinate = publishCoordinateOf(preview);
  const source = coordinate.source === undefined ? '' : `、source=${coordinate.source}`;
  return `坐标：target=${coordinate.target}${source}\n${versionHintOf(preview)}`;
}

function sourcesOf(preview: PublishPreview): string | undefined {
  const rows = preview.sources ?? [];
  const publishable = rows.filter(
    (one) => sourceCapabilitiesOf({ kind: 'git', policy: one.policy }).publishable,
  );
  if (publishable.length < 2 && preview.sourceProblem === undefined) {
    return undefined;
  }
  const active = preview.market?.sourceId;
  return [
    '可发布的来源：',
    ...rows.map(
      (one) => {
        const mark = active === undefined ? (one.selected ? '●' : '○') : one.id === active ? '●' : '○';
        const note = one.selected && one.id !== active ? '（设置默认）' : '';
        const writable = sourceCapabilitiesOf({ kind: 'git', policy: one.policy }).publishable;
        return `  ${mark} ${one.id} · ${one.label} · ${one.url}${note}${writable ? '' : '（仅读取）'}`;
      },
    ),
  ].join('\n');
}

function gateOf(gate: GateState | undefined, now: number): string | undefined {
  if (gate === undefined) return undefined;
  if (gate.state === 'fresh') {
    const left = Math.max(1, Math.ceil((gate.expiresAt - now) / 60000));
    return `发布前置：自动检查 已过 ${timeOf(gate.at)}（还剩 ${left} 分钟）`;
  }
  return `发布前置：自动检查 ${gate.problem}`;
}

function installedOf(options: PublishStatusOptions): string | undefined {
  if (options.installed !== true) return undefined;
  return '本机：已安装的那一份不随发布更新 —— 发布只写出口；本机运行的是哪一版，由安装 / 更新决定';
}

function readinessGapsOf(preview: PublishPreview) {
  return publishGapsOf({
    target: preview.market === undefined ? 'team' : 'market',
    gatesOn: false,
    category: preview.category ?? '',
    changelog: preview.changelog,
    acceptance: preview.acceptance,
  });
}

function acceptanceOf(preview: PublishPreview): string | undefined {
  const acceptance = preview.acceptance;
  const gap = readinessGapsOf(preview).find((one) => one.kind === 'acceptance');
  if (gap === undefined) {
    return acceptance === undefined ? undefined : `发布前置：验收已勾选（${acceptance.checked}/${acceptance.total}）`;
  }
  if (gap.kind !== 'acceptance') return undefined;
  if (gap.state === 'missing') {
    return '发布前置：还没有 design.json —— 真卡片逐条验收后 design accept';
  }
  if (gap.state === 'empty') return '发布前置：验收清单为空 —— 先在 design.json 写验收项';
  return `发布前置：验收还差 ${gap.total - gap.checked} 条（${gap.checked}/${gap.total}）—— 真卡片逐条验过后 design accept`;
}

export interface PublishStatusOptions {
  readonly gate?: GateState | undefined;
  readonly now?: number;
  readonly installed?: boolean | undefined;
}

export function publishStatusOf(preview: PublishPreview | null, options: PublishStatusOptions = {}): string {
  if (preview === null) return '';
  const now = options.now ?? Date.now();
  const market = preview.market !== undefined;
  const labels = market
    ? preview.labels === undefined || preview.labels.length === 0
      ? '标签尚未设置（可选，最多两个）'
      : `标签：${preview.labels.join(' · ')}`
    : undefined;
  const category = market
    ? preview.category === undefined
      ? '分类：尚未设置；发布到市场时提供一个短词（category）'
      : `分类：${preview.category}`
    : undefined;
  const changelogGap = readinessGapsOf(preview).find((one) => one.kind === 'changelog');
  const changelog =
    preview.changelog === undefined
      ? undefined
      : changelogGap === undefined
        ? `发布前置：CHANGELOG 中已有 ${preview.changelog.version}`
        : `发布前置：CHANGELOG 缺少 ${preview.changelog.version} 版本；发布时提供 changelogNote（会先创建文件）`;
  return [
    destinationOf(preview),
    coordinateOf(preview),
    installedOf(options),
    sourcesOf(preview),
    gateOf(options.gate, now),
    acceptanceOf(preview),
    changelog,
    category,
    labels,
  ]
    .filter((one) => one !== undefined)
    .join('\n');
}

export function renderList(root: string, modules: readonly DiyModule[], shape: WorkspaceShape = 'bare'): string {
  if (modules.length === 0) {
    const what =
      shape === 'workspace'
        ? '它声明了 workspace，但里面的包没有一个报 dsh.workbench.unit'
        : shape === 'package'
          ? '它是一个包（有 package.json），但没声明 dsh.workbench.unit，也没声明 workspace'
          : '它没有 package.json（空项目或散落的文件都属于这一类）';
    return [
      `这个工作区中没有模块源码（${root}）。${what}；当前会话也尚未安装任何模块。`,
      '只看面板或调试模块界面时不需要模块（workbench_diy_panel 可直接查看）。',
      '要在这里创建模块：先调用 workbench_diy_plan（destination=board / headless）。流程走到「创建模块」后执行：',
      'pnpm exec dsh-wb-module init <名字> --dir <包目录>/module-<名字> --template diy。',
      '目录按该仓库的实际情况确定，不要为了创建模块而强行修改其结构。',
    ].join('\n');
  }
  const lines = modules.map(
    (one) =>
      `${one.unit} · ${one.installed ? '已安装' : '未安装'} · ${one.name}` +
      (one.description === '' ? '' : `\n${' '.repeat(one.unit.length)}      ${one.description}`),
  );
  const pending = modules.filter((one) => !one.installed);
  const footer =
    pending.length === 0
        ? '均已安装过：修改源码后调用 workbench_diy_build（宿主侧秒级热换；修改 client.js 后刷新页面）。'
        : '安装：workbench_diy_install（unit=<上述 unit>）';
  return `工作区：${root}\n${lines.join('\n')}\n\n${footer}`;
}
