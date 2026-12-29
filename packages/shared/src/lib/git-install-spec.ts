import { gitHttpsUrlOf, gitPathTextOf, gitSourceTextOf } from './git-address.js';
export { gitHttpsUrlOf as gitInstallUrlOf } from './git-address.js';

export interface GitInstallSpecParts {
  readonly url: string;
  readonly ref: string;
  readonly path?: string;
  readonly package?: string;
}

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

export function gitInstallPartsOf(spec: string): GitInstallSpecParts | undefined {
  const text = String(spec).trim();
  if (!text.startsWith('git+')) return undefined;
  const rest = text.slice(4);
  const hash = rest.indexOf('#');
  if (hash === -1) return undefined;
  const url = rest.slice(0, hash);
  const after = rest.slice(hash + 1);
  const amp = after.indexOf('&');
  const ref = (amp === -1 ? after : after.slice(0, amp)).trim();
  if (url === '' || ref === '') return undefined;
  const path = gitInstallPathOf(text);
  const name = gitInstallPackageOf(text);
  return {
    url,
    ref,
    ...(path === undefined ? {} : { path }),
    ...(name === undefined ? {} : { package: name }),
  };
}
