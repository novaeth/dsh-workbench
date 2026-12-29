import { PLUGIN_ID, asRecord, forgetUserRegistry, isRegistryDependencySpec, setUserRegistry, text } from '@dsh-workbench/shared/host-internal';
import { PACKAGE_REGISTRY_RESOURCE, type PackageRegistryPayload } from '@dsh-workbench/shared/contract/protocol/bundle-install';

export interface PackageRegistryRequest {
  readonly pkg: string;
  readonly registry: string | null;
}

export interface PackageRegistryDeps {
  readonly profileDir: string | null;
  readonly specOf: (pkg: string) => string | undefined;
  readonly installed: (pkg: string) => { readonly version: string } | undefined;
  readonly workbench: (pkg: string) => { readonly version: string; readonly local?: boolean } | undefined;
  readonly plugin?: (pkg: string) => { readonly local?: boolean; readonly registry?: string } | undefined;
  readonly effective: (pkg: string) => string | undefined;
}

function normalizeRegistryUrl(value: string): string | undefined {
  const trimmed = value.trim();
  if (!URL.canParse(trimmed)) return undefined;
  const url = new URL(trimmed);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined;
  if (url.username !== '' || url.password !== '') return undefined;
  if (!url.pathname.endsWith('/')) url.pathname += '/';
  return url.href;
}

export function parsePackageRegistryAction(payload: unknown): PackageRegistryRequest {
  const record = asRecord(payload);
  if (record === undefined) throw new Error('包注册表写入需要一个对象：{ pkg, registry }');
  const pkg = text(record['pkg']);
  if (pkg === '') throw new Error('pkg 不能为空');
  const raw = record['registry'];
  if (raw === null) return { pkg, registry: null };
  const value = text(raw);
  if (value === '') return { pkg, registry: null };
  const registry = normalizeRegistryUrl(value);
  if (registry === undefined) {
    throw new Error('包注册表地址需要以 http:// 或 https:// 开头，凭据请写在 ~/.npmrc');
  }
  return { pkg, registry };
}

export function packageRegistryAction(deps: PackageRegistryDeps): {
  readonly resource: string;
  handle(payload: unknown): Promise<PackageRegistryPayload>;
} {
  return {
    resource: PACKAGE_REGISTRY_RESOURCE,
    async handle(payload) {
      const { pkg, registry } = parsePackageRegistryAction(payload);
      const { profileDir } = deps;
      if (profileDir === null) throw new Error('没有可写的 profile');
      const workbench = pkg === PLUGIN_ID ? deps.workbench(pkg) : undefined;
      const installed = deps.installed(pkg);
      const plugin = deps.plugin?.(pkg);
      if (workbench === undefined && installed === undefined && plugin === undefined) {
        throw new Error('这个包还没安装完成，刷新后再试');
      }
      const managed =
        workbench !== undefined
          ? workbench.local !== true
          : plugin !== undefined
            ? plugin.local !== true
            : isRegistryDependencySpec(deps.specOf(pkg) ?? '');
      if (!managed) throw new Error('这个包从 Git 或本地安装，更新不经过包注册表');
      if (registry === null) forgetUserRegistry(profileDir, pkg);
      else setUserRegistry(profileDir, pkg, registry);
      return { ok: true, registry: registry ?? deps.effective(pkg) ?? null };
    },
  };
}
