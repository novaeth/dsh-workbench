import type { DshHostContext, DshToolDefinition, DshToolRegistry, DshToolRunContext } from '@dsh-workbench/shared/host';
import {
  CHANGELOG_FILE,
  CHANGELOG_KINDS,
  productWrite,
  quoteShellArg,
  workspaceWrite,
  type ShellResult,
  type WriteIntent,
} from '@dsh-workbench/shared/host';
import type { DiyModule } from '@/shared/api/host/diy-modules';
import { toolchainRun, unitToolchainOf } from './diy-toolchain';
import { jsonOf } from './diy-browser';
import {
  acquireReleaseLock,
  adoptTarballFile,
  cleanupStaging,
  mirrorJournal,
  prepareStaging,
  releaseReleaseLock,
} from '@/shared/api/host/diy-release-staging';
import { asRecord, asText, OUTPUT, plainJson } from './diy-context';
import { publishAuthorOf, publishRequestOf, releaseArgvOf, type PublishAuthorHint, type PublishPreviewOf } from './publish-request';
import { RELEASE_TARGETS } from '@dsh-workbench/shared/contract/protocol/release';
import { DIY_PUBLISH_TOOL } from '../unit';
import { clearGatePass } from './diy-gate';
import { shellClientEnvOf } from '@/shared/api/host/shell-client-env';

export const PUBLISH_TIMEOUT_MS = 30 * 60 * 1000;

export interface PublishToolDeps {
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

function needsUserPayload(payload: Record<string, unknown>): Record<string, unknown> {
  const needs = asRecord(payload['needsUser']);
  const stepText = asText(needs['text']);
  const command = asText(needs['command']);
  return plainJson({
    ...payload,
    text: [
      `还差一步：${stepText}`,
      ...(command === '' ? [] : [`命令：${command}`]),
      '做完带 target / version 再调一次（会重新审批、自动检查重新运行）。',
    ].join('\n'),
  });
}

function resumablePayload(payload: Record<string, unknown>, unit: string): Record<string, unknown> {
  const resumeInfo = asRecord(payload['resume']);
  return plainJson({
    ...payload,
    text: [
      `发布中断在第 ${asText(resumeInfo['phase'])} 步：${asText(payload['text'])}`,
      `再调一次 workbench_diy_publish（unit=${unit}, resume=true）：接续状态、不接续批准，会重新审批、自动检查重新运行。`,
    ].join('\n'),
  });
}

type PublishOutcome =
  | { readonly kind: 'done'; readonly payload: Record<string, unknown> }
  | { readonly kind: 'needs-user'; readonly payload: Record<string, unknown> }
  | { readonly kind: 'resumable'; readonly payload: Record<string, unknown> }
  | { readonly kind: 'failed'; readonly error: Error };

function outcomeOf(result: ShellResult, unit: string): PublishOutcome {
  const payload = jsonOf(result.stdout);
  if (result.exitCode === 3 && payload !== undefined) return { kind: 'needs-user', payload: needsUserPayload(payload) };
  if (result.exitCode === 4 && payload !== undefined) return { kind: 'resumable', payload: resumablePayload(payload, unit) };
  if (result.exitCode !== 0 || payload === undefined) {
    const tail = `${result.stderr}\n${result.stdout}`.trim().split('\n').slice(-6).join(' | ');
    return { kind: 'failed', error: new Error(`发布没走通（exit ${String(result.exitCode)}）${tail === '' ? '' : `：${tail}`}`) };
  }
  return { kind: 'done', payload };
}

function publishProblemOf(payload: Record<string, unknown>): string | undefined {
  if (payload['ok'] === false) {
    const reason = asText(payload['text']);
    return `市场索引这一步回的是失败，这次没发出去${reason === '' ? '' : `：${reason}`}`;
  }
  if (asText(payload['target']) !== 'market') return undefined;
  if (asText(asRecord(payload['market'])['url']) !== '' && asText(payload['install']) !== '') return undefined;
  return '市场索引这一步没给出市场地址或安装命令 —— 这次没发出去。重发一次；再这样先把本地索引镜像同步到 origin 再发。';
}

function versionProblemOf(payload: Record<string, unknown>, asked: string): string | undefined {
  if (asked === '' || ['patch', 'minor', 'major'].includes(asked)) return undefined;
  const got = asText(payload['version']);
  if (got === asked) return undefined;
  return `发布回来的版本是 ${got === '' ? '（空）' : got}，不是这次审批的 ${asked}：按没发出去处理，确认后带上正确的 version 重新调用。`;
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
  const git = asRecord(payload['git']);
  const targetOfPayload = asText(payload['target']);
  const text =
    options.verify
      ? [`已核过 ${name}@${released}`, `安装：${install}`, '没有重新发布。'].join('\n')
      : payload['refresh'] === true
        ? [
            payload['refreshed'] === true
              ? `已刷新 ${name} 的市场元数据（版本 ${released} 不变）`
              : `${name} 的市场元数据本来就是这样，未改动`,
            `市场索引：${asText(asRecord(payload['market'])['url'])}`,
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
                  `已发到市场索引 ${asText(asRecord(payload['market'])['url'])}`,
                  `安装：${install}`,
                  '已从索引仓库侧核过产物。',
                ].join('\n')
              : targetOfPayload === 'local'
                ? '没发，留在本机。'
                : [
                    `已发布 ${name}@${released} → ${registry}`,
                    `换台机器安装：${install}`,
                    '包内容已经从源上核过（dist/host.js / client.js / package.json 都在）。',
                  ].join('\n');
  const changelog = asRecord(payload['changelog']);
  const changelogLine =
    asText(changelog['action']) === 'written'
      ? `更新日志：已写进 ${CHANGELOG_FILE} 的 ${asText(changelog['version'])}`
      : asText(changelog['action']) === 'kept'
        ? `更新日志：这一版已有（${asText(changelog['version'])}），没动`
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

export function registerPublishTool(
  ctx: DshHostContext,
  tools: DshToolRegistry,
  deps: PublishToolDeps,
): () => void {
  const publishTool: DshToolDefinition = {
    name: DIY_PUBLISH_TOOL,
    description:
      '用户说发布后：把模块发到 target 指定的出口。target 与 source 按 status 的「坐标」拿；version 自己定' +
      '（patch / minor / major 让工具链按变更算，或写一个不低于 status 给的下限的绝对版本）。' +
      '发布前先跑 workbench_diy_gate。缺更新日志带 changelogNote；缺市场分类带 category；labels 可选（最多两个）。',
    parameters: {
      type: 'object',
      properties: {
        unit: { type: 'string', description: '模块标识（workbench_diy_status 会给出）。' },
        changelogNote: {
          type: 'string',
          description: '当前版本改了什么，一行一条；缺更新日志时必填（会先建文件）。',
        },
        changelogType: {
          type: 'string',
          enum: [...CHANGELOG_KINDS],
          description: '变更类型；不填按 changed。',
        },
        labels: {
          type: 'array',
          items: { type: 'string' },
          description:
            '市场标签，可选，最多两个短词；会替换原有标签。',
        },
        category: {
          type: 'string',
          description:
            '市场分类，一个短词（如「任务与协作」）。发市场且条目无分类时必填；' +
            '会替换原有分类。',
        },
        target: {
          type: 'string',
          enum: [...RELEASE_TARGETS],
          description:
            '发布出口：团队源 / 公共 npm / 安装包 / git / 模块市场索引；不填见 status 的坐标行。',
        },
        version: {
          type: 'string',
          description: 'patch / minor / major 由工具链按变更算，或 x.y.z；不低于 status 给的下限。',
        },
        source: textField('来源 id（见「可发布的来源」）；不填用唯一可发布的源。'),
        verify: boolField('只核验已发布的包（交接验证码后使用），不再发布；无需批准。'),
        resume: boolField('接续中断时（出口与版本仍要带上，不一致会被拒；审批不沿用）。'),
        license: textField('公开发布用的许可证（MIT / Apache-2.0 / 仓库已有 LICENSE）。'),
        author: textField('署名（姓名，或 姓名 <邮箱>）；用户点名才传，否则按模块声明或推断。'),
        refresh: boolField('只刷新市场元数据（标题 / 作者 / 说明 / 标签），不升版本、不重发产物。'),
      },
      required: ['unit'],
      additionalProperties: false,
    },
    output: OUTPUT,
    async execute(raw: unknown, exec: DshToolRunContext) {
      const { root, found, seam, bin } = await unitToolchainOf(ctx, exec, deps.resolve, raw, '发布');
      const request = publishRequestOf(raw);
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
      const key = [found.unit, request.target === '' ? 'default' : request.target, root] as const;
      const clearPass = (): void => {
        clearGatePass({ workspace: root, unit: found.unit, name: found.name });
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
            const versionProblem = versionProblemOf(first, request.version);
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
        const versionProblem = versionProblemOf(merged, request.version);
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
  };

  return tools.register(publishTool);
}
