import type { PublishPreview } from '@dsh-workbench/shared/contract/protocol/market-index';
import { toolchainArgvOf } from '@/shared/api/host/diy/diy-toolchain';
import { recordOf } from '@dsh-workbench/shared/host-internal/guards';
import { text as asText } from '@dsh-workbench/shared/host-internal/guards';
import { sourceDeniedOf } from './publish-rule';

export interface PublishRequest {
  readonly target: string;
  readonly source: string;
  readonly version: string;
  readonly license: string;
  readonly changelogNote: string;
  readonly changelogType: string;
  readonly labels: readonly string[];
  readonly category: string;
  readonly author: string;
  readonly verify: boolean;
  readonly resume: boolean;
  readonly refresh: boolean;
}

export type PublishMode = 'publish' | 'preflight';

export type PublishPreviewOf = (
  root: string,
  unit: string,
  options?: { readonly source?: string },
) => PublishPreview | null;

export type PublishAuthorHint = (root: string, unit: string) => Promise<string | undefined>;

export type PublishRequestResult =
  | { readonly ok: true; readonly request: PublishRequest }
  | { readonly ok: false; readonly problem: string };

export interface PublishRequestOptions {
  readonly labelsTooMany?: 'request' | 'approval' | undefined;
}

export interface PublishCoordinate {
  readonly target: string;
  readonly source?: string;
}

export interface PublishCoordinateAsk {
  readonly target?: string | undefined;
  readonly refresh?: boolean | undefined;
}

const TEXT_FIELDS = [
  'target',
  'source',
  'version',
  'license',
  'changelogNote',
  'changelogType',
  'category',
  'author',
] as const;

function textFieldsOf(
  args: Readonly<Record<string, unknown>>,
): Pick<PublishRequest, (typeof TEXT_FIELDS)[number]> {
  return Object.fromEntries(TEXT_FIELDS.map((key) => [key, asText(args[key])])) as Pick<
    PublishRequest,
    (typeof TEXT_FIELDS)[number]
  >;
}

function labelsOf(
  value: unknown,
  labelsTooMany: 'request' | 'approval',
): { readonly labels: readonly string[] } | { readonly problem: string } {
  if (!Array.isArray(value) || value.length === 0) return { labels: [] };
  const labels: string[] = [];
  for (const one of value) {
    if (typeof one !== 'string') return { problem: '标签是 1–2 个短词：每项一行非空文字' };
    const trimmed = one.trim();
    if (trimmed === '' || /[\r\n]/u.test(trimmed)) {
      return { problem: '标签是 1–2 个短词：每项一行非空文字' };
    }
    labels.push(trimmed);
  }
  const unique = [...new Set(labels)];
  if (unique.length > 2) {
    return {
      problem:
        labelsTooMany === 'approval'
          ? `标签最多两个（收到 ${String(unique.length)} 个）。挑选最能说明该模块用途的 1–2 个。`
          : `标签最多两个（收到 ${String(unique.length)} 个）；挑选最能说明模块用途的`,
    };
  }
  return { labels: unique };
}

function requestProblemOf(request: Omit<PublishRequest, 'labels'>): string | undefined {
  if (request.target === 'local' && (request.refresh || request.verify)) {
    return 'target=local 不能和 refresh / verify 一起用：留在本机既没有元数据可刷，也没有可核验的发布。';
  }
  if (request.refresh && request.target !== '' && request.target !== 'market') {
    return '刷新只对模块市场：target 只能空（按市场）或 market，其余出口不支持 refresh。';
  }
  if (request.refresh && request.version !== '') {
    return '刷新市场元数据不接受 version：它不升版本、不重发产物。去掉 version 再来一次。';
  }
  const sourceProblem = sourceDeniedOf({
    target: request.target,
    source: request.source,
    refresh: request.refresh,
    verify: request.verify,
  });
  if (sourceProblem !== undefined) return sourceProblem;
  if (/[\r\n]/u.test(request.category)) {
    return '分类只接受一个短词，不能包含换行。';
  }
  return undefined;
}

export function publishRequestOf(
  raw: unknown,
  options: PublishRequestOptions = {},
): PublishRequestResult {
  const args = recordOf(raw);
  const fields: Omit<PublishRequest, 'labels'> = {
    ...textFieldsOf(args),
    verify: args['verify'] === true,
    resume: args['resume'] === true,
    refresh: args['refresh'] === true,
  };
  const problem = requestProblemOf(fields);
  if (problem !== undefined) return { ok: false, problem };
  const labels = labelsOf(args['labels'], options.labelsTooMany ?? 'request');
  if (!('labels' in labels)) return { ok: false, problem: labels.problem };
  const request: PublishRequest = { ...fields, labels: labels.labels };
  return { ok: true, request };
}

export function publishCoordinateOf(
  preview: PublishPreview | null,
  asked: PublishCoordinateAsk = {},
): PublishCoordinate {
  const target =
    asked.refresh === true
      ? 'market'
      : asked.target !== undefined && asked.target !== ''
        ? asked.target
        : preview?.market !== undefined
          ? 'market'
          : preview?.registry !== undefined
            ? 'team'
            : 'tarball';
  const source = target === 'market' ? preview?.market?.sourceId : undefined;
  return { target, ...(source === undefined ? {} : { source }) };
}

export async function publishAuthorOf(
  request: PublishRequest,
  previewOf: PublishPreviewOf,
  inferredAuthorOf: PublishAuthorHint,
  root: string,
  unit: string,
): Promise<string> {
  if (request.verify || request.target === 'local') return request.author;
  if (request.author !== '') return request.author;
  const options = request.source === '' ? undefined : { source: request.source };
  if ((previewOf(root, unit, options)?.author ?? '') !== '') return '';
  return (await inferredAuthorOf(root, unit)) ?? '';
}

export function releaseArgvOf(
  bin: string,
  dir: string,
  request: PublishRequest,
  author: string,
  mode: PublishMode,
): string[] {
  const argv = [...toolchainArgvOf(bin), 'release', '--cwd', dir, '--json'];
  if (mode === 'preflight') argv.push('--preflight');
  else argv.push(request.verify ? '--verify' : '--yes');
  if (request.resume) argv.push('--resume');
  if (request.target !== '') argv.push('--target', request.target);
  if (request.source !== '') argv.push('--index-source', request.source);
  if (request.version !== '') argv.push('--version', request.version);
  if (request.license !== '') argv.push('--license', request.license);
  if (author !== '') argv.push('--author', author);
  if (request.changelogNote !== '') argv.push('--changelog-note', request.changelogNote);
  if (request.changelogType !== '') argv.push('--changelog-type', request.changelogType);
  for (const label of request.labels) argv.push('--label', label);
  if (request.category !== '') argv.push('--category', request.category);
  if (request.refresh) argv.push('--refresh');
  return argv;
}
