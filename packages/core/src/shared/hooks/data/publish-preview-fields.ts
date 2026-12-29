import { singleLineTextOf } from '@dsh-workbench/shared';

export type PublishPreviewFieldKey =
  | 'unit'
  | 'version'
  | 'author'
  | 'changelog'
  | 'changelogType'
  | 'workspace'
  | 'session'
  | 'target'
  | 'source';

export interface PublishPreviewFieldSpec {
  readonly key: PublishPreviewFieldKey;
  readonly arg?: string | undefined;
  readonly param: string;
  readonly normalize: 'text' | 'raw';
  readonly omit: 'never' | 'empty' | 'blank';
  readonly inKey: boolean;
}

export interface PublishPreviewInput {
  readonly unit?: string | undefined;
  readonly version?: string | undefined;
  readonly author?: string | undefined;
  readonly changelog?: string | undefined;
  readonly changelogType?: string | undefined;
  readonly workspace?: string | undefined;
  readonly session?: string | undefined;
  readonly target?: string | undefined;
  readonly source?: string | undefined;
}

export interface PublishPreviewDeps {
  readonly workspace?: string | undefined;
  readonly session?: string | undefined;
}

export const PUBLISH_PREVIEW_FIELDS: readonly PublishPreviewFieldSpec[] = [
  { key: 'unit', arg: 'unit', param: 'unit', normalize: 'text', omit: 'never', inKey: true },
  { key: 'version', arg: 'version', param: 'version', normalize: 'text', omit: 'empty', inKey: true },
  { key: 'author', arg: 'author', param: 'author', normalize: 'text', omit: 'empty', inKey: true },
  { key: 'changelog', arg: 'changelogNote', param: 'changelog', normalize: 'raw', omit: 'blank', inKey: true },
  { key: 'changelogType', arg: 'changelogType', param: 'changelogType', normalize: 'text', omit: 'empty', inKey: true },
  { key: 'workspace', param: 'workspace', normalize: 'raw', omit: 'empty', inKey: true },
  { key: 'session', param: 'session', normalize: 'raw', omit: 'empty', inKey: true },
  { key: 'target', arg: 'target', param: 'target', normalize: 'text', omit: 'empty', inKey: true },
  { key: 'source', arg: 'source', param: 'source', normalize: 'text', omit: 'empty', inKey: true },
];

function rawOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function depValueOf(field: PublishPreviewFieldSpec, deps: PublishPreviewDeps): string | undefined {
  if (field.key === 'workspace') return deps.workspace;
  if (field.key === 'session') return deps.session;
  return undefined;
}

function argValueOf(field: PublishPreviewFieldSpec, args: Readonly<Record<string, unknown>>): string {
  const raw = field.arg === undefined ? undefined : args[field.arg];
  return field.normalize === 'text' ? singleLineTextOf(raw) : rawOf(raw);
}

export function publishPreviewInputOf(
  args: Readonly<Record<string, unknown>>,
  deps: PublishPreviewDeps = {},
): PublishPreviewInput {
  const input: Record<string, string | undefined> = {};
  for (const field of PUBLISH_PREVIEW_FIELDS) {
    const value = field.arg === undefined ? depValueOf(field, deps) : argValueOf(field, args);
    if (value !== undefined) input[field.key] = value;
  }
  return input as PublishPreviewInput;
}

export function publishPreviewQueryOf(input: PublishPreviewInput): Record<string, string> {
  const query: Record<string, string> = {};
  for (const field of PUBLISH_PREVIEW_FIELDS) {
    const value = input[field.key];
    if (field.omit === 'never') {
      query[field.param] = value ?? '';
      continue;
    }
    if (value === undefined) continue;
    if (field.omit === 'empty' ? value === '' : value.trim() === '') continue;
    query[field.param] = value;
  }
  return query;
}

export function publishPreviewKeyOf(
  args: Readonly<Record<string, unknown>>,
  deps: PublishPreviewDeps = {},
): string {
  const values: string[] = [];
  for (const field of PUBLISH_PREVIEW_FIELDS) {
    if (!field.inKey) continue;
    values.push(field.arg === undefined ? (depValueOf(field, deps) ?? '') : String(args[field.arg] ?? ''));
  }
  return values.join('\u0000');
}

export function publishPreviewArgOf(
  args: Readonly<Record<string, unknown>>,
  key: PublishPreviewFieldKey,
): string {
  const field = PUBLISH_PREVIEW_FIELDS.find((one) => one.key === key);
  return field === undefined ? '' : argValueOf(field, args);
}
