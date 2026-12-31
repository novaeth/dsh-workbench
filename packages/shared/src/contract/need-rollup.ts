import type { ExtensionNeed, LibNeed, Need, NeedKind, NeedStatus } from './needs.js';
import { needIdOf, worstNeedStatusOf } from './needs.js';
/**
 * 聚合共享桶时读的一条 need 读数（与 NeedState 结构兼容）。
 */
export interface SharedNeedState {
  readonly id: string;
  readonly kind: NeedKind;
  readonly name: string;
  readonly status: NeedStatus;
  readonly installed?: string | undefined;
  readonly latest?: string | undefined;
  readonly command?: string | undefined;
}

/**
 * 聚合共享桶时读的单元能力结论（与 UnitCapability 结构兼容）。
 */
export interface SharedNeedCapability {
  readonly released?: boolean | undefined;
  readonly needs: readonly SharedNeedState[];
}

/**
 * 聚合共享桶时读的模块清单（与 UnitManifest 结构兼容）。
 */
export interface SharedNeedManifest {
  readonly id: string;
  readonly needs?: readonly Need[] | undefined;
}

/**
 * 一份共享依赖（kind:name）跨模块聚合出来的一桶。
 */
export interface SharedNeedBucket {
  readonly id: string;
  readonly kind: 'extension' | 'lib';
  readonly name: string;
  readonly users: readonly string[];
  readonly needs: readonly (ExtensionNeed | LibNeed)[];
  readonly status: NeedStatus;
  readonly purpose?: string | undefined;
  readonly installed?: string | undefined;
  readonly latest?: string | undefined;
  readonly command?: string | undefined;
}

/**
 * 共享依赖聚合的入参。
 */
export interface SharedNeedBucketOptions {
  readonly manifests: readonly SharedNeedManifest[];
  readonly capabilityOf: (unit: string) => SharedNeedCapability | undefined;
  readonly isReleased?: ((unit: string) => boolean) | undefined;
}

/**
 * 把各模块声明的 extension / lib need 按 kind:name 聚合成共享桶：
 * 放手的模块不算使用者也不贡献状态；桶状态取最差一条（unchecked 比 ok 差）。
 * @param options 清单、能力读数与放手判定。
 * @returns 仍有使用者的一组共享桶。
 */
export function sharedNeedBucketsOf(options: SharedNeedBucketOptions): SharedNeedBucket[] {
  const buckets = new Map<string, {
    readonly kind: 'extension' | 'lib';
    readonly name: string;
    readonly users: string[];
    readonly needs: (ExtensionNeed | LibNeed)[];
    readonly statuses: NeedStatus[];
    purpose?: string;
    installed?: string;
    latest?: string;
    command?: string;
  }>();
  for (const manifest of options.manifests) {
    const capability = options.capabilityOf(manifest.id);
    const released = options.isReleased !== undefined ? options.isReleased(manifest.id) : capability?.released === true;
    if (released) continue;
    for (const need of manifest.needs ?? []) {
      if (need.kind !== 'extension' && need.kind !== 'lib') continue;
      const id = `${need.kind}:${need.name}`;
      let bucket = buckets.get(id);
      if (bucket === undefined) {
        bucket = { kind: need.kind, name: need.name, users: [], needs: [], statuses: [] };
        buckets.set(id, bucket);
      }
      if (bucket.purpose === undefined && need.purpose !== undefined) bucket.purpose = need.purpose;
      bucket.users.push(manifest.id);
      bucket.needs.push(need);
      const state = capability?.needs.find((item) => item.id === needIdOf(need));
      bucket.statuses.push(state?.status ?? 'unchecked');
      if (bucket.installed === undefined && state?.installed !== undefined) bucket.installed = state.installed;
      if (bucket.latest === undefined && state?.latest !== undefined) bucket.latest = state.latest;
      if (bucket.command === undefined && state?.command !== undefined) bucket.command = state.command;
    }
  }
  return [...buckets.values()]
    .filter((bucket) => bucket.users.length > 0)
    .map((bucket) => ({
      id: `${bucket.kind}:${bucket.name}`,
      kind: bucket.kind,
      name: bucket.name,
      users: [...bucket.users],
      needs: [...bucket.needs],
      status: worstNeedStatusOf(bucket.statuses),
      ...(bucket.purpose === undefined ? {} : { purpose: bucket.purpose }),
      ...(bucket.installed === undefined ? {} : { installed: bucket.installed }),
      ...(bucket.latest === undefined ? {} : { latest: bucket.latest }),
      ...(bucket.command === undefined ? {} : { command: bucket.command }),
    }));
}
