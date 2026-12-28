import {
  bumpedVersionOf,
  compareVersions,
  isValidVersion,
  type ApprovalCall,
  type ApprovalDetail,
  type ApprovalVerdict,
} from '@dsh-workbench/shared/host';
import type { PublishPreview } from '@dsh-workbench/shared/contract/protocol/market-index';
import { publishClaimDenyOf } from './publish-claim';
import { copiesOf } from '../approval/approval-questions';
import { gateCredentialSwitch, type GateCredentialSwitch } from '@/shared/api/host/workbench/gate-switch';
import { DIY_PUBLISH_TOOL } from '../../unit';
import type { PublishPreflightLookup, PublishPreviewAsk, PublishPreviewLookup } from '../tools/tool-descriptor';

export type {
  PublishApprovalPreview,
  PublishPreflightAsk,
  PublishPreflightLookup,
  PublishPreviewAsk,
  PublishPreviewLookup,
} from '../tools/tool-descriptor';

function acceptanceGapOf(preview: PublishPreview): string | undefined {
  const acceptance = preview.acceptance;
  if (acceptance === undefined) return '还没有 design.json（先建卡验收）';
  if (acceptance.total === 0) return '验收清单为空（design.json）';
  if (acceptance.checked < acceptance.total) {
    return `验收还差 ${acceptance.total - acceptance.checked} 条（design accept）`;
  }
  return undefined;
}

function preflightGapsOf(
  preview: PublishPreview | null,
  target: string,
  gatesOn: boolean,
  skip: 'changelog' | 'category' | 'none',
): readonly string[] {
  if (preview === null) return [];
  const gaps: string[] = [];
  if (gatesOn) gaps.push('自动检查（workbench_diy_gate）要跑过且未过期');
  if (skip !== 'category' && target === 'market' && (preview.category ?? '') === '') {
    gaps.push('分类未设置（category）');
  }
  if (skip !== 'changelog' && preview.changelog?.missing === true) {
    gaps.push(`更新日志缺 ${preview.changelog.version}（changelogNote）`);
  }
  const acceptance = acceptanceGapOf(preview);
  if (acceptance !== undefined) gaps.push(acceptance);
  return gaps;
}

function argsOf(call: ApprovalCall): Record<string, unknown> {
  const raw = call.arguments;
  return typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
}

function textOf(raw: Record<string, unknown>, key: string): string {
  return typeof raw[key] === 'string' ? String(raw[key]).trim() : '';
}

function pair(zh: string, en: string): ApprovalDetail {
  return { zh, en };
}

function labelsOfArgs(raw: Record<string, unknown>): readonly string[] {
  const value = raw['labels'];
  if (!Array.isArray(value)) return [];
  const labels = value.filter((one): one is string => typeof one === 'string' && one.trim() !== '');
  return [...new Set(labels.map((one) => one.trim()))];
}

export function publishVerdict(
  call: ApprovalCall,
  preview?: (ask: PublishPreviewAsk) => PublishPreviewLookup,
  preflight?: PublishPreflightLookup,
  gateSwitch?: () => GateCredentialSwitch,
): ApprovalVerdict {
  const raw = argsOf(call);
  const refresh = raw['refresh'] === true;
  const verify = raw['verify'] === true;
  const gatesOn = (gateSwitch ?? gateCredentialSwitch)().enabled;
  const asked = textOf(raw, 'target');
  if (asked === 'local' && (refresh || verify)) {
    return { kind: 'deny', reason: 'target=local 不能和 refresh / verify 一起用：留在本机既没有元数据可刷，也没有可核验的发布。' };
  }
  if (refresh && asked !== '' && asked !== 'market') {
    return { kind: 'deny', reason: '刷新只对模块市场：target 只能空（按市场）或 market，其余出口不支持 refresh。' };
  }
  if (refresh && textOf(raw, 'version') !== '') {
    return { kind: 'deny', reason: '刷新市场元数据不接受 version：它不升版本、不重发产物。去掉 version 再来一次。' };
  }
  if (verify || asked === 'local') return { kind: 'allow' };
  const unit = textOf(raw, 'unit');
  const askedAuthor = textOf(raw, 'author');
  const lookup =
    unit === ''
      ? undefined
      : preview?.({
          ...(call.workspace === undefined ? {} : { workspace: call.workspace }),
          ...(call.session === undefined ? {} : { session: call.session }),
          unit,
          ...(askedAuthor === '' ? {} : { author: askedAuthor }),
          ...(textOf(raw, 'source') === '' ? {} : { source: textOf(raw, 'source') }),
        });
  if (lookup !== undefined && !lookup.ok) return { kind: 'deny', reason: lookup.reason };
  const found = lookup?.ok === true ? lookup.preview : null;
  if (found?.sourceProblem !== undefined) {
    const problem = found.sourceProblem;
    return {
      kind: 'deny',
      reason:
        problem.reason === 'missing'
          ? `没有这个模块来源：${problem.id}。现有的：${problem.known.join('、') || '（空）'}。`
          : `模块来源 ${problem.id} 只能读取，不能作为发布出口。可发布的：${problem.known.join('、') || '（空）'}。`,
    };
  }
  const target = refresh
    ? 'market'
    : asked === ''
      ? found?.market === undefined
        ? found?.registry === undefined
          ? 'tarball'
          : 'team'
        : 'market'
      : asked;
  const source = textOf(raw, 'source');
  if (source !== '' && target !== 'market' && !refresh) {
    return { kind: 'deny', reason: 'source 只用于模块市场：其他出口不接受 source，不能静默写索引。' };
  }
  const claimReason = publishClaimDenyOf(found?.claim, found?.name ?? unit);
  if (source === '' && target !== 'tarball' && target !== 'local' && claimReason !== undefined) {
    return { kind: 'deny', reason: claimReason };
  }
  const label = unit === '' ? '工作台模块' : `工作台模块 [${unit}]`;
  const labelEn = unit === '' ? 'the workbench module' : `the workbench module [${unit}]`;
  const askedVersion = textOf(raw, 'version');
  const isBumpKeyword = ['patch', 'minor', 'major'].includes(askedVersion);
  const absoluteVersion = askedVersion !== '' && !isBumpKeyword;
  const localVersion = found?.version ?? '';
  const nextVersion = found?.market?.nextVersion ?? '';
  const latestPublished = found?.market?.latestPublished ?? '';
  if (!refresh && absoluteVersion && !isValidVersion(askedVersion)) {
    return {
      kind: 'deny',
      reason:
        `version 要写 x.y.z 或 x.y.z-alpha.0 这类 SemVer 预发布（也可以写 patch / minor / major）；「${askedVersion}」不是版本号。` +
        (latestPublished === '' ? '' : `已发布的最高版本是 ${latestPublished}。`),
    };
  }
  const askedTargetVersion = isBumpKeyword
    ? bumpedVersionOf(localVersion, askedVersion)
    : absoluteVersion
      ? askedVersion
      : '';
  if (!refresh && absoluteVersion) {
    const localOrder = localVersion === '' ? undefined : compareVersions(askedVersion, localVersion);
    if (localOrder !== undefined && localOrder < 0) {
      return {
        kind: 'deny',
        reason:
          `version=${askedVersion} 不可用：它低于模块当前版本 ${localVersion}，发布的版本号不能倒退` +
          (latestPublished === ''
            ? '。'
            : `；市场上已发布的最高版本是 ${latestPublished}，新版本要严格高于它。`),
      };
    }
    const publishedOrder = latestPublished === '' ? undefined : compareVersions(askedVersion, latestPublished);
    if (publishedOrder !== undefined && publishedOrder <= 0) {
      return {
        kind: 'deny',
        reason:
          `version=${askedVersion} 不可用：市场上已发布的最高版本是 ${latestPublished}，新版本要严格高于它` +
          `${nextVersion === '' ? '' : `（例如 ${nextVersion}）`}。` +
          '市场里的版本只往上走；要按变更升一档就写 patch / minor / major，让工具链自己算。',
      };
    }
  }
  if (!refresh && isBumpKeyword && askedTargetVersion !== undefined && latestPublished !== '') {
    const order = compareVersions(askedTargetVersion, latestPublished);
    if (order !== undefined && order <= 0) {
      return {
        kind: 'deny',
        reason:
          `version=${askedVersion} 算出来的是 ${askedTargetVersion}，不高于市场上已发布的最高版本 ${latestPublished}；` +
          '版本只往上走，换一个更大的档位或直接写绝对版本号。',
      };
    }
  }
  if (!refresh && target !== 'local' && askedVersion === '') {
    const sourceId = found?.market?.sourceId ?? '';
    const wanted = [
      `target=${target}`,
      ...(target === 'market' ? [`source=${sourceId === '' ? '（见“可发布的来源”）' : sourceId}`] : []),
    ].join('、');
    const gaps = preflightGapsOf(found, target, gatesOn, 'none');
    const local = localVersion === '' ? '模块当前版本' : localVersion;
    const bound =
      latestPublished === ''
        ? `要不低于 ${local}（模块当前版本）`
        : `要高于 ${latestPublished}（已发布的最高版本），且不低于 ${local}（模块当前版本）`;
    const example = nextVersion === '' ? '' : `，例如 ${nextVersion}`;
    return {
      kind: 'deny',
      reason: [
        `发布坐标未定全，这次还没进审批：${wanted}；version 也没给。`,
        `version 自己定：patch / minor / major 让工具链按变更算，或写一个绝对版本（${bound}${example}）。`,
        ...(gaps.length === 0 ? [] : [`发布前还会检查：${gaps.join('；')}。`]),
      ].join('\n'),
    };
  }
  if (!refresh && found?.changelog?.missing === true && textOf(raw, 'changelogNote') === '') {
    const gaps = preflightGapsOf(found, target, gatesOn, 'changelog');
    return {
      kind: 'deny',
      reason:
        `当前版本尚未提供更新日志（${found.changelog.version}）。提供 changelogNote（一行一条）后再调用；` +
        '发布时会一并写入 CHANGELOG.md 并随包发布' +
        (gaps.length === 0 ? '' : `\n另外还缺：${gaps.join('；')}。`),
    };
  }
  const category = typeof raw['category'] === 'string' ? raw['category'].trim() : '';
  if (/[\r\n]/u.test(category)) {
    return { kind: 'deny', reason: '分类只接受一个短词，不能包含换行。' };
  }
  const labels = labelsOfArgs(raw);
  if (labels.length > 2) {
    return {
      kind: 'deny',
      reason: `标签最多两个（收到 ${String(labels.length)} 个）。挑选最能说明该模块用途的 1–2 个。`,
    };
  }
  if (target === 'market' && category === '' && (found?.category ?? '') === '') {
    const gaps = preflightGapsOf(found, target, gatesOn, 'category');
    return {
      kind: 'deny',
      reason:
        '该模块尚未设置模块市场分类。发布到市场时用 category 指定一个短词（说明它属于哪类，例如「任务与协作」）；' +
        '已有分类则无需传入。' +
        (gaps.length === 0 ? '' : `\n另外还缺：${gaps.join('；')}。`),
    };
  }
  const copies = copiesOf(label, labelEn);
  const copy = copies[target] ?? copies['team'];
  const shownVersion = askedTargetVersion !== '' ? askedTargetVersion : (found?.version ?? '');
  const targetLabel =
    found === null
      ? target
      : target === 'market' && found.market !== undefined
        ? `${found.name}@${shownVersion} → market (${found.market.url})`
        : `${found.name}@${shownVersion} → ${target}${found.registry === undefined ? '' : ` (${found.registry})`}`;
  const question = refresh
    ? pair(
        `只刷新${label}在模块市场的元数据（标题 / 作者 / 说明 / 标签 / 分类），不更新版本、不重新发布产物，允许吗？`,
        `Only refresh ${labelEn}'s market metadata (title, author, description, labels, category); no version bump, no artifacts. Allow?`,
      )
    : pair(copy.zh, copy.en);
  return {
    kind: 'ask',
    reason:
      `${DIY_PUBLISH_TOOL} ${targetLabel}${refresh ? '（元数据）' : ''}` +
      (gatesOn ? '' : '（自动检查凭据已关闭：本次不校验凭据，发布时仍会运行自动检查）'),
    question,
    fallback: question,
    headline: refresh
      ? { zh: '刷新市场元数据', en: 'Refresh market metadata' }
      : { zh: '发布模块', en: 'Publish module' },
    ...(preflight === undefined
      ? {}
      : {
          preflight: () =>
            preflight({
              ...(call.workspace === undefined ? {} : { workspace: call.workspace }),
              ...(call.session === undefined ? {} : { session: call.session }),
              unit,
              arguments: call.arguments,
            }),
        }),
  };
}

export function publishVerdictFor(
  call: ApprovalCall,
  preview: ((ask: PublishPreviewAsk) => PublishPreviewLookup) | undefined,
  preflight?: PublishPreflightLookup | undefined,
): ApprovalVerdict | undefined {
  return publishVerdict(call, preview, preflight);
}
