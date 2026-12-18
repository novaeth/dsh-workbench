import semver from 'semver';
import type { DshHostContext } from '../../../api/dsh.js';
import { text } from '../../../contract/guards.js';
import { readJsonObject } from '../fs/read-json.js';

export type DshRequirementSource = 'engines' | 'peer';

export interface DshRequirement {
  readonly pkg: string;
  readonly range: string;
  readonly source: DshRequirementSource;
  readonly peer?: string | undefined;
}

export interface DshManifestFields {
  readonly name?: string | undefined;
  readonly engines?: Readonly<Record<string, unknown>> | undefined;
  readonly peerDependencies?: Readonly<Record<string, unknown>> | undefined;
}

export type DshCompatibility =
  | { readonly verdict: 'compatible' }
  | { readonly verdict: 'incompatible'; readonly requirements: readonly DshRequirement[] }
  | {
      readonly verdict: 'unknown';
      readonly reason: 'no-requirement' | 'peer-only' | 'missing-dsh-version' | 'malformed';
      readonly requirements: readonly DshRequirement[];
    };

export function dshRequirementsOf(manifest: DshManifestFields): readonly DshRequirement[] {
  const pkg = typeof manifest.name === 'string' && manifest.name !== '' ? manifest.name : '(unknown)';
  const engines = manifest.engines ?? {};
  const engineRange = engines['dsh'];
  if (typeof engineRange === 'string' && engineRange.trim() !== '') {
    return [{ pkg, range: engineRange.trim(), source: 'engines' }];
  }
  const peers = manifest.peerDependencies ?? {};
  const found: DshRequirement[] = [];
  for (const [name, range] of Object.entries(peers)) {
    if (name !== '@deepseek-ai/dsh' && !name.startsWith('@deepseek-ai/dsh-')) continue;
    if (typeof range !== 'string' || range.trim() === '') continue;
    found.push({ pkg, range: range.trim(), source: 'peer', peer: name });
  }
  return found;
}

export function dshCompatibilityOf(input: {
  readonly requirements: readonly DshRequirement[];
  readonly dshVersion?: string | undefined;
}): DshCompatibility {
  const requirements = input.requirements;
  if (requirements.length === 0) return { verdict: 'unknown', reason: 'no-requirement', requirements };
  const engines = requirements.filter((item) => item.source === 'engines');
  if (engines.length === 0) return { verdict: 'unknown', reason: 'peer-only', requirements };
  const version = input.dshVersion?.trim() ?? '';
  if (version === '' || semver.valid(version) === null) {
    return { verdict: 'unknown', reason: 'missing-dsh-version', requirements };
  }
  const unsatisfied: DshRequirement[] = [];
  let malformed = false;
  for (const requirement of engines) {
    const range = semver.validRange(requirement.range);
    if (range === null) {
      malformed = true;
      continue;
    }
    if (!semver.satisfies(version, range, { includePrerelease: true })) unsatisfied.push(requirement);
  }
  if (unsatisfied.length > 0) return { verdict: 'incompatible', requirements: unsatisfied };
  if (malformed) return { verdict: 'unknown', reason: 'malformed', requirements };
  return { verdict: 'compatible' };
}

/**
 * 读宿主现场里「运行中 dsh 的安装锚点」：`profileContext.installAnchor` 就是那份 `package.json`。
 * @param ctx 宿主上下文。
 * @returns 绝对路径；上下文里没有这一项时为 null。
 */
/**
 * 按 dsh 自己的加载判据算「哪些要求没满足」：声明了 `engines.dsh` 就只认它，否则每个 dsh peer 都得满足
 * ——和 `dshCompatibilityOf` 的保守口径不同，这里 peer 参与判定，因为 dsh 就是这么拦的。
 * @param input 要求列表与运行中 dsh 的版本。
 * @returns 没满足的要求；空数组表示都满足；undefined 表示读不到 dsh 版本、判不了。
 */
export function dshUnsatisfiedOf(input: {
  readonly requirements: readonly DshRequirement[];
  readonly dshVersion?: string | undefined;
}): readonly DshRequirement[] | undefined {
  const version = input.dshVersion?.trim() ?? '';
  if (version === '' || semver.valid(version) === null) return undefined;
  const engines = input.requirements.filter((item) => item.source === 'engines');
  const judged = engines.length > 0 ? engines : input.requirements;
  const unsatisfied: DshRequirement[] = [];
  for (const requirement of judged) {
    const range = semver.validRange(requirement.range);
    if (range === null || !semver.satisfies(version, range)) {
      unsatisfied.push(requirement);
    }
  }
  return unsatisfied;
}

export function dshInstallAnchorOf(ctx: DshHostContext): string | null {
  const anchor = text(ctx.get('profileContext')?.installAnchor);
  return anchor === '' ? null : anchor;
}

/**
 * 读宿主正在跑的那份 dsh 的版本：只有安装锚点一个来源，读不到就是 undefined。
 * @param installAnchor 运行中 dsh 的 `package.json` 绝对路径（`dshInstallAnchorOf(ctx)`）。
 * @returns 版本与它的出处；没有锚点或清单里的版本不合法时为 undefined。
 */
export function dshVersionFrom(
  installAnchor: string | null | undefined,
): { readonly version: string; readonly from: string } | undefined {
  const file = text(installAnchor);
  if (file === '') return undefined;
  const version = readJsonObject(file)?.['version'];
  return typeof version === 'string' && semver.valid(version) !== null ? { version, from: file } : undefined;
}

export function dshVersionIn(installAnchor: string | null | undefined): string | undefined {
  return dshVersionFrom(installAnchor)?.version;
}
