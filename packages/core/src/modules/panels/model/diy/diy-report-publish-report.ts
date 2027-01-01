import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc.js';

dayjs.extend(utc);
import type { PublishPreview } from '@dsh-workbench/shared/contract/protocol/market-index';
import { sourceCapabilitiesOf } from '@dsh-workbench/shared/host-internal/supply';
import { now as clockNow } from '@dsh-workbench/shared/host-internal/runtime';
import { publishGapsOf } from '@/shared/api/host/publish/publish-gaps';
import { gateCredentialSwitch, type GateCredentialSwitch } from '@/shared/api/host/workbench/gate-switch';
import { publishCoordinateOf } from '../publish/publish-request';
import type { GateState } from './diy-gate';

function timeOf(ms: number): string {
  return `${dayjs(ms).utc().format('HH:mm:ss')}Z`;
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

function acceptanceOf(preview: PublishPreview): string | undefined {
  const acceptance = preview.acceptance;
  const gap = publishGapsOf({
    target: publishCoordinateOf(preview).target,
    gatesOn: false,
    acceptance,
  }).find((one) => one.kind === 'acceptance');
  if (gap === undefined) {
    return acceptance === undefined
      ? undefined
      : `发布前置：验收已勾选（${acceptance.checked}/${acceptance.total}）`;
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
  readonly gateSwitch?: (() => GateCredentialSwitch) | undefined;
}

export function publishStatusOf(preview: PublishPreview | null, options: PublishStatusOptions = {}): string {
  if (preview === null) return '';
  const now = options.now ?? clockNow();
  const gatesOn = (options.gateSwitch ?? gateCredentialSwitch)().enabled;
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
  const changelogGap = publishGapsOf({
    target: publishCoordinateOf(preview).target,
    gatesOn,
    changelog: preview.changelog,
  }).find((one) => one.kind === 'changelog');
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
