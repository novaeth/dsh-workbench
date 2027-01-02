import { installSpecPackageOf } from './install-spec-source.js';

export type MarketTargetKind = 'unit' | 'plugin' | 'shared' | 'spec' | 'workbench';

const TARGET_PREFIXES: readonly { readonly kind: MarketTargetKind; readonly prefix: string }[] = [
  { kind: 'spec', prefix: 'spec:' },
  { kind: 'plugin', prefix: 'plugin:' },
  { kind: 'shared', prefix: 'shared:' },
  { kind: 'workbench', prefix: 'workbench:' },
  { kind: 'unit', prefix: 'unit:' },
];

const SHARED_KINDS = ['lib', 'extension', 'bin'] as const;

export const DEPENDENCY_KINDS = ['extension', 'lib'] as const;

export type DependencyKind = (typeof DEPENDENCY_KINDS)[number];

const SHARED_ROW_KINDS = ['lib', 'extension'] as const;

function hasKind(id: string): boolean {
  return SHARED_KINDS.some((kind) => id.startsWith(`${kind}:`));
}

/**
 * 这条活动目标属于哪一类：认得的前缀按表取，没有前缀的是模块。
 * @param target 形如 `unit:<id>` / `plugin:<pkg>` / `shared:<id>` / `spec:<spec>` / `workbench:self` 的目标。
 * @returns 目标类别；认不出前缀时为 `unit`。
 */
export function targetKindOf(target: string): MarketTargetKind {
  return TARGET_PREFIXES.find((one) => target.startsWith(one.prefix))?.kind ?? 'unit';
}

/**
 * 去掉目标前缀后的那一段。
 * @param target 带前缀的市场目标。
 * @returns 前缀之后的正文；没有前缀时是原样。
 */
export function targetBodyOf(target: string): string {
  const found = TARGET_PREFIXES.find((one) => target.startsWith(one.prefix));
  return found === undefined ? target : target.slice(found.prefix.length);
}

/**
 * 按类别取这条目标的正文，类别不对时不要答案。
 * @param target 市场目标。
 * @param kind 要取的类别。
 * @returns 这条目标确实是该类别时给出正文，否则 undefined。
 */
export function targetBodyOfKind(target: string, kind: MarketTargetKind): string | undefined {
  const found = TARGET_PREFIXES.find((one) => one.kind === kind);
  return found === undefined || !target.startsWith(found.prefix) ? undefined : target.slice(found.prefix.length);
}

/**
 * 市场行 id 编成动作目标：共用依赖（`lib:` / `extension:`）带上前缀。
 * @param id 市场行 id。
 * @returns 该行的动作目标；不是共用依赖行时为 undefined。
 */
export function sharedTargetOfRow(id: string): string | undefined {
  return SHARED_ROW_KINDS.some((kind) => id.startsWith(`${kind}:`)) ? `shared:${id}` : undefined;
}

const TARGET_ROW_KINDS: readonly MarketTargetKind[] = ['unit', 'plugin', 'spec', 'workbench'];

/**
 * 这个 id 已经写成市场动作目标的形态，编成行 id 时不再套 `unit:`。
 * 共用依赖的 `shared:` 不在其中：带它的行 id 指的是一个模块，照旧按模块目标处理。
 * @param id 市场行 id 或动作目标。
 * @returns 已经是模块 / 插件 / spec / 工作台目标时为 true。
 */
export function isMarketTargetId(id: string): boolean {
  return TARGET_ROW_KINDS.some((kind) => targetBodyOfKind(id, kind) !== undefined);
}

export function sharedTargetOf(id: string): string {
  return `shared:${hasKind(id) ? id : `lib:${id}`}`;
}

export function sharedIdOfTarget(target: string): string | undefined {
  if (targetKindOf(target) !== 'shared') return undefined;
  const id = targetBodyOf(target);
  return hasKind(id) ? id : undefined;
}

export function sharedNameOfTarget(target: string): string | undefined {
  const id = sharedIdOfTarget(target);
  if (id === undefined) return undefined;
  const name = id.slice(id.indexOf(':') + 1);
  return name === '' ? undefined : name;
}

export function parseDependencyId(
  id: string,
): { readonly kind: DependencyKind; readonly name: string } | undefined {
  const at = id.indexOf(':');
  if (at <= 0) return undefined;
  const kind = id.slice(0, at);
  const name = id.slice(at + 1).trim();
  if (!(DEPENDENCY_KINDS as readonly string[]).includes(kind) || name === '') return undefined;
  return { kind: kind as DependencyKind, name };
}

export function sharedPartsOfTarget(
  target: string,
): { readonly kind: DependencyKind; readonly name: string } | undefined {
  const id = sharedIdOfTarget(target);
  return id === undefined ? undefined : parseDependencyId(id);
}

export function targetNameOf(target: string): string | undefined {
  if (targetKindOf(target) === 'shared') return sharedNameOfTarget(target);
  const body = targetBodyOf(target).trim();
  return body === '' ? undefined : body;
}

/**
 * spec 目标指向哪个包：取 `spec:` 之后的正文，再按安装规格解析出包名。
 * @param target 市场目标。
 * @returns 是 spec 目标且解析出包名时给出包名，否则 undefined。
 */
export function specPackageOfTarget(target: string): string | undefined {
  const spec = targetBodyOfKind(target, 'spec');
  return spec === undefined ? undefined : installSpecPackageOf(spec);
}
