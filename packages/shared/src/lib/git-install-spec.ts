import { gitHttpsUrlOf, gitPathTextOf, gitSourceTextOf } from './git-address.js';
export { gitHttpsUrlOf as gitInstallUrlOf } from './git-address.js';

export function gitInstallSourceOf(url: string | undefined): string {
  return gitSourceTextOf(String(url ?? ''));
}

export function gitInstallSpecOf(url: string, ref: string, path?: string): string {
  const base = `git+${url}#${ref}`;
  return path === undefined ? base : `${base}&path:/${path}`;
}

export function marketInstallOf(url: string, commit: string, path: string | undefined): string {
  const suffix = String(path ?? '').replace(/^\/+/, '');
  return gitInstallSpecOf(
    gitHttpsUrlOf(url),
    commit,
    suffix === '' || suffix === '.' ? undefined : suffix,
  );
}

export function gitInstallPathOf(spec: string): string | undefined {
  const at = spec.indexOf('&path:');
  if (at === -1) return undefined;
  const path = gitPathTextOf(spec.slice(at + '&path:'.length).trim());
  return path === '' ? undefined : path;
}

export function gitInstallPackageOf(spec: string): string | undefined {
  const path = gitInstallPathOf(spec);
  if (path === undefined) return undefined;
  const parts = path.split('/').filter((part) => part !== '');
  const last = parts[parts.length - 1];
  if (last === undefined) return undefined;
  const parent = parts[parts.length - 2];
  return parent !== undefined && parent.startsWith('@') ? `${parent}/${last}` : last;
}
