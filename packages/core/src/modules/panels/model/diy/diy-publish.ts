import type { DshHostContext, DshToolRunContext } from '@dsh-workbench/shared/host-internal/dsh';
import { quoteShellArg } from '@dsh-workbench/shared/host-internal/platform';
import { CHANGELOG_FILE, CHANGELOG_KINDS } from '@dsh-workbench/shared/host-internal/runtime';
import { productWrite, workspaceWrite, type WriteIntent } from '@dsh-workbench/shared/host-internal/seam';
import { type ShellResult } from '@dsh-workbench/shared/host-internal/shell';
import { manifestAt } from '@dsh-workbench/shared/host-internal/workspace';
import type { DiyModule } from '@/shared/api/host/diy/diy-modules';
import { toolchainRun, unitToolchainOf } from './diy-toolchain';
import {
  acquireReleaseLock,
  adoptTarballFile,
  cleanupStaging,
  mirrorJournal,
  prepareStaging,
  releaseReleaseLock,
} from '@/shared/api/host/diy-recon/diy-release-staging';
import { recordOf } from '@dsh-workbench/shared/host-internal/guards';
import { DIY_OUTPUT as OUTPUT, plainJson } from '../tools/tool-output';
import { text as asText } from '@dsh-workbench/shared/host-internal/guards';
import { publishAuthorOf, publishRequestOf, releaseArgvOf, type PublishAuthorHint, type PublishPreviewOf } from '../publish/publish-request';
import { RELEASE_TARGETS } from '@dsh-workbench/shared/contract/protocol/release';
import { DIY_PUBLISH_TOOL } from '../../unit';
import { clearGatePass, type GatePassStore } from './diy-gate';
import { shellClientEnvOf } from '@/shared/api/host/workbench/shell-client-env';
import { requiredTextParse } from '../tools/tool-params';
import type { PanelsToolDescriptor } from '../tools/tool-descriptor';
import { publishVerdictFor } from '../publish/publish-approval';
import { publishVersionFactsOf } from '@/shared/api/host/publish/publish-version';
import {
  releaseCliResultOf,
  releaseCliTailOf,
  type ReleaseCliNeeds,
  type ReleaseCliResume,
} from '../publish/release-cli-result';

export const PUBLISH_TIMEOUT_MS = 30 * 60 * 1000;

export interface PublishToolDeps {
  readonly gates: GatePassStore;
  readonly resolve: (root: string, raw: unknown) => DiyModule;
  readonly previewOf: PublishPreviewOf;
  readonly inferredAuthorOf: PublishAuthorHint;
}

export interface PublishToolRuntime {
  readonly ctx: DshHostContext;
  readonly gates: GatePassStore;
  readonly resolve: (root: string, raw: unknown) => DiyModule;
  readonly previewOf: PublishPreviewOf;
  readonly inferredAuthorOf: PublishAuthorHint;
}

interface ReleaseRun {
  readonly intent: WriteIntent;
  readonly session?: unknown;
  readonly env?: Readonly<Record<string, string>> | undefined;
}

function adoptTarball(payload: Record<string, unknown>, unit: string): Record<string, unknown> {
  const file = asText(payload['file']);
  const dest = adoptTarballFile(file, unit);
  if (dest === undefined) return payload;
  const install = asText(payload['install']);
  return {
    ...payload,
    file: dest,
    ...(install === '' ? {} : { install: install.split(file).join(dest) }),
  };
}

function needsUserPayload(payload: Record<string, unknown>, needs: ReleaseCliNeeds): Record<string, unknown> {
  return plainJson({
    ...payload,
    text: [
      `还差一步：${needs.text}`,
      ...(needs.command === '' ? [] : [`命令：${needs.command}`]),
      '做完带 target / version 再调一次（会重新审批、自动检查重新运行）。',
    ].join('\n'),
  });
}

function resumablePayload(
  payload: Record<string, unknown>,
  unit: string,
  resume: ReleaseCliResume,
): Record<string, unknown> {
  return plainJson({
    ...payload,
    text: [
      `发布中断在第 ${resume.phase} 步：${asText(payload['text'])}`,
      `再调一次 workbench_diy_publish（unit=${unit}，resume=true，并带上同样的 target / version；发市场还要 source）：` +
        '接续状态、不接续批准，会重新审批、自动检查重新运行。',
    ].join('\n'),
  });
}

type PublishOutcome =
  | { readonly kind: 'done'; readonly payload: Record<string, unknown> }
  | { readonly kind: 'needs-user'; readonly payload: Record<string, unknown> }
  | { readonly kind: 'resumable'; readonly payload: Record<string, unknown> }
  | { readonly kind: 'failed'; readonly error: Error };

function outcomeOf(result: ShellResult, unit: string): PublishOutcome {
  const parsed = releaseCliResultOf(result);
  if (parsed.kind === 'needs-user') {
    return { kind: 'needs-user', payload: needsUserPayload(parsed.payload, parsed.needs) };
  }
  if (parsed.kind === 'resumable') {
    return { kind: 'resumable', payload: resumablePayload(parsed.payload, unit, parsed.resume) };
  }
  if (parsed.kind !== 'done' || parsed.payload === undefined) {
    const tail = releaseCliTailOf(parsed, 6);
    return {
      kind: 'failed',
      error: new Error(`发布未完成（exit ${String(parsed.exitCode)}）${tail === '' ? '' : `：${tail}`}`),
    };
  }
  return { kind: 'done', payload: parsed.payload };
}

function publishProblemOf(payload: Record<string, unknown>): string | undefined {
  if (payload['ok'] === false) {
    const reason = asText(payload['text']);
    return `市场索引这一步回的是失败，这次没发出去${reason === '' ? '' : `：${reason}`}`;
  }
  if (asText(payload['target']) !== 'market') return undefined;
  if (asText(recordOf(payload['market'])['url']) !== '' && asText(payload['install']) !== '') return undefined;
  return '市场索引这一步没给出市场地址或安装命令 —— 本次未发布。重发一次；仍失败先把本地索引镜像同步到 origin 再发。';
}

function versionProblemOf(
  payload: Record<string, unknown>,
  asked: string,
  localVersion: string,
  latestPublished: string | undefined,
): string | undefined {
  if (asked === '') return undefined;
  const versionFacts = publishVersionFactsOf({
    localVersion: localVersion,
    ...(latestPublished === undefined ? {} : { latestPublished }),
    asked,
  });
  const keyword = versionFacts.decision?.source === 'bump';
  const expected = versionFacts.expected;
  if (expected === undefined) return undefined;
  const got = asText(payload['version']);
  if (got === expected) return undefined;
  return (
    `发布回来的版本是 ${got === '' ? '（空）' : got}，不是这次审批的 ${expected}` +
    `${keyword ? `（${asked}）` : ''}：按没发出去处理，确认后带上正确的 version 重新调用。`
  );
}

function successPayloadOf(
  payload: Record<string, unknown>,
  found: DiyModule,
  options: { readonly verify: boolean },
): Record<string, unknown> {
  const name = asText(payload['name']);
  const released = asText(payload['version']);
  const registry = asText(payload['registry']);
  const file = asText(payload['file']);
  const install = asText(payload['install']);
  const git = recordOf(payload['git']);
  const targetOfPayload = asText(payload['target']);
  const text =
    options.verify
      ? [`已核过 ${name}@${released}`, `安装：${install}`, '没有重新发布。'].join('\n')
      : payload['refresh'] === true
        ? [
            payload['refreshed'] === true
              ? `已刷新 ${name} 的市场元数据（版本 ${released} 不变）`
              : `${name} 的市场元数据本来就是这样，未改动`,
            `市场索引：${asText(recordOf(payload['market'])['url'])}`,
          ].join('\n')
        : targetOfPayload === 'tarball'
          ? [`安装包在 ${file}`, `本机安装：${install}`, '这个安装包可以在别处安装。'].join('\n')
          : targetOfPayload === 'git'
            ? [
                `已推到 ${asText(git['url'])}（tag ${asText(git['tag'])}）`,
                `安装：${install}`,
                '已核过 tag 里的产物。',
              ].join('\n')
            : targetOfPayload === 'market'
              ? [
                  `已发到市场索引 ${asText(recordOf(payload['market'])['url'])}`,
                  `安装：${install}`,
                  '已从索引仓库侧核过产物。',
                ].join('\n')
              : targetOfPayload === 'local'
                ? '未发布：产物保留在本机。'
                : [
                    `已发布 ${name}@${released} → ${registry}`,
                    `换台机器安装：${install}`,
                    '包内容已经从源上核过（dist/host.js / client.js / package.json 都在）。',
                  ].join('\n');
  const changelog = recordOf(payload['changelog']);
  const changelogLine =
    asText(changelog['action']) === 'written'
      ? `更新日志：已写进 ${CHANGELOG_FILE} 的 ${asText(changelog['version'])}`
      : asText(changelog['action']) === 'kept'
        ? `更新日志：当前版本已有（${asText(changelog['version'])}），保持不变`
        : '';
  const labelList = Array.isArray(payload['labels'])
    ? (payload['labels'] as readonly unknown[]).map((one) => asText(one)).filter((one) => one !== '')
    : [];
  const labelsLine =
    labelList.length === 0 || (targetOfPayload !== 'market' && payload['refresh'] !== true)
      ? ''
      : `标签：${labelList.join(' · ')}`;
  const categoryLine =
    asText(payload['category']) === '' || (targetOfPayload !== 'market' && payload['refresh'] !== true)
      ? ''
      : `分类：${asText(payload['category'])}`;
  const tail = [changelogLine, labelsLine, categoryLine].filter((one) => one !== '').join('\n');
  return plainJson({ ...payload, unit: found.unit, text: tail === '' ? text : `${text}\n${tail}` });
}

function withPhasePayloads(
  first: Record<string, unknown>,
  second: Record<string, unknown>,
): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...first, ...second };
  delete merged['stop'];
  if (merged['changelog'] === undefined && first['changelog'] !== undefined) {
    merged['changelog'] = first['changelog'];
  }
  if (merged['changes'] === undefined && first['changes'] !== undefined) {
    merged['changes'] = first['changes'];
  }
  if (merged['labels'] === undefined && first['labels'] !== undefined) {
    merged['labels'] = first['labels'];
  }
  if (merged['category'] === undefined && first['category'] !== undefined) {
    merged['category'] = first['category'];
  }
  return merged;
}

const textField = (description: string) => ({ type: 'string', description });

const boolField = (description: string) => ({ type: 'boolean', description });

export const publishToolDescriptors: readonly PanelsToolDescriptor<PublishToolRuntime>[] = [
  {
    name: DIY_PUBLISH_TOOL,
    writes: true,
    description:
      '用户明确要求后发布模块；先跑 workbench_diy_gate，target / source 照 status 的「坐标」。',
    parameters: {
      type: 'object',
      properties: {
        unit: { type: 'string', description: '模块标识（见 workbench_diy_status）。' },
        changelogNote: {
          type: 'string',
          description: '这个版本改了什么，一行一条；缺更新日志时必填（会先建文件）。',
        },
        changelogType: {
          type: 'string',
          enum: [...CHANGELOG_KINDS],
          description: '变更类型；不填按 changed。',
        },
        labels: {
          type: 'array',
          items: { type: 'string' },
          description: '市场标签，可选，最多两个短词；会替换原标签。',
        },
        category: {
          type: 'string',
          description:
            '市场分类，一个短词（如「任务与协作」）；发市场且条目无分类时必填，会替换原分类。',
        },
        target: {
          type: 'string',
          enum: [...RELEASE_TARGETS],
          description:
            '发布出口：团队源 / 公共 npm / 安装包 / git / 市场；不填看 status 的坐标。',
        },
        version: {
          type: 'string',
          description:
            'patch / minor / major 或 x.y.z（含预发布）；高于已发布最高版本且不低于当前版本；不填会被拒。',
        },
        source: textField('来源 id（见「可发布的来源」）；不填用唯一可发布的源。'),
        verify: boolField('只核验已发布的包（交接验证码后），不再发布；无需批准。'),
        resume: boolField('接续中断时（出口与版本仍要带上，不一致会被拒；审批不沿用）。'),
        license: textField('公开发布用的许可证（MIT / Apache-2.0 / 仓库已有 LICENSE）。'),
        author: textField('署名（姓名，或 姓名 <邮箱>）；用户点名才传，否则按声明或推断。'),
        refresh: boolField('只刷新市场元数据（标题 / 作者 / 说明 / 标签），不升版本、不重发产物。'),
      },
      required: ['unit'],
      additionalProperties: false,
    },
    output: OUTPUT,
    parse: requiredTextParse(DIY_PUBLISH_TOOL, 'unit', '模块标识；已安装与可用见 workbench_diy_status'),
    approval(call, deps) {
      return publishVerdictFor(call, deps.publishPreview, deps.publishPreflight);
    },
    async execute(raw: unknown, exec: DshToolRunContext, deps: PublishToolRuntime) {
      const { root, found, seam, bin } = await unitToolchainOf(deps.ctx, exec, deps.resolve, raw, '发布');
      const localVersion = asText(manifestAt(found.dir)?.['version']);
      const requestResult = publishRequestOf(raw);
      if (!requestResult.ok) throw new Error(requestResult.problem);
      const request = requestResult.request;
      const author = await publishAuthorOf(request, deps.previewOf, deps.inferredAuthorOf, root, found.unit);
      const argv = releaseArgvOf(bin, found.dir, request, author, 'publish');
      const run = async (
        extra: readonly string[],
        release: ReleaseRun,
        base: readonly string[] = argv,
      ): Promise<ShellResult> =>
        toolchainRun(
          seam,
          {
            command: [...base, ...extra].map((one) => quoteShellArg(one)).join(' '),
            intent: release.intent,
            ...(release.session === undefined ? {} : { session: release.session }),
            ...(release.env === undefined ? {} : { env: release.env }),
            cwd: root,
            timeoutMs: PUBLISH_TIMEOUT_MS,
          },
        );
      if (request.verify || request.refresh) {
        const outcome = outcomeOf(await run([], { intent: productWrite() }), found.unit);
        if (outcome.kind === 'failed') throw outcome.error;
        if (outcome.kind !== 'done') return plainJson(outcome.payload);
        return plainJson(successPayloadOf(outcome.payload, found, { verify: request.verify }));
      }
      const versionPreview =
        request.version === ''
          ? null
          : deps.previewOf(root, found.unit, request.source === '' ? undefined : { source: request.source });
      const latestPublished = versionPreview?.latestPublished ?? versionPreview?.market?.latestPublished;
      const key = [found.unit, request.target === '' ? 'default' : request.target, root] as const;
      const clearPass = (): void => {
        clearGatePass(deps.gates, { workspace: root, unit: found.unit, name: found.name });
      };
      const lock = acquireReleaseLock(...key);
      if (lock === undefined) {
        throw new Error('这个模块正在另一个发布里（同一工作区、同一出口）：等它结束再发。');
      }
      try {
        const staging = prepareStaging(...key, request.resume);
        const env = { DSH_WB_RELEASE_HOME: staging, ...shellClientEnvOf(import.meta.url) };
        const session = exec.agent?.session;
        const workspace = await run(['--workspace-only'], {
          intent: workspaceWrite(),
          ...(session === undefined ? {} : { session }),
          env,
        });
        const firstOutcome = outcomeOf(workspace, found.unit);
        mirrorJournal(staging, found.unit);
        if (firstOutcome.kind === 'failed') throw firstOutcome.error;
        if (firstOutcome.kind !== 'done') return plainJson(firstOutcome.payload);
        const first = firstOutcome.payload;
        if (first['stop'] !== 'workspace-only' || asText(first['target']) === 'local') {
          cleanupStaging(...key);
          if (asText(first['target']) !== 'local') {
            const versionProblem = versionProblemOf(first, request.version, localVersion, latestPublished);
            if (versionProblem !== undefined) throw new Error(versionProblem);
            clearPass();
          }
          return plainJson(first);
        }
        const resolvedVersion = asText(first['version']);
        const indexArgv =
          resolvedVersion === ''
            ? argv
            : releaseArgvOf(bin, found.dir, { ...request, version: resolvedVersion }, author, 'publish');
        const indexOutcome = outcomeOf(
          await run(['--index-only'], { intent: productWrite(), env }, indexArgv),
          found.unit,
        );
        mirrorJournal(staging, found.unit);
        if (indexOutcome.kind === 'failed') throw indexOutcome.error;
        if (indexOutcome.kind !== 'done') return plainJson(indexOutcome.payload);
        const merged = adoptTarball(withPhasePayloads(first, indexOutcome.payload), found.unit);
        const problem = publishProblemOf(merged);
        if (problem !== undefined) throw new Error(problem);
        const versionProblem = versionProblemOf(merged, request.version, localVersion, latestPublished);
        if (versionProblem !== undefined) {
          cleanupStaging(...key);
          throw new Error(versionProblem);
        }
        cleanupStaging(...key);
        clearPass();
        return plainJson(successPayloadOf(merged, found, { verify: false }));
      } finally {
        releaseReleaseLock(lock);
      }
    },
  },
];

export function publishToolRuntimeOf(ctx: DshHostContext, deps: PublishToolDeps): PublishToolRuntime {
  return {
    ctx,
    gates: deps.gates,
    resolve: deps.resolve,
    previewOf: deps.previewOf,
    inferredAuthorOf: deps.inferredAuthorOf,
  };
}
