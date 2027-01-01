import { gitAddressOf } from './git-address.js';
import { gitInstallPackageOf } from './git-install-spec.js';


const PACKED_ARTIFACT = /\.(?:tgz|tar\.gz|tar)$/i;
const LOCAL_PREFIX = /^(?:link:|file:)/;
const LOCAL_PATH = /^(?:\.{0,2}[\\/]|[a-z]:[\\/])/i;
const GIT_SPEC = /^(?:git\+|git:|github:|gitlab:|bitbucket:)/i;
const OTHER_DIRECT_SPEC = /^(?:https?:|ssh:|workspace:)/i;
const SCHEME = /^([a-z][a-z0-9+.-]*):/i;
const PROTOCOL_SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const SCP_LIKE = /^[^@/\s]+@[^:/\s]+:/;
const NPM_ALIAS_REST = /^(?:@[^/@]+\/)?[^@/]+(?:@(.+))?$/;

export type InstallSpecKind = 'local' | 'packed' | 'git' | 'registry' | 'other';

export interface InstallSpecSource {
  readonly kind: InstallSpecKind;
  readonly localPath?: string;
  readonly direct: boolean;
  readonly registry: boolean;
  readonly updatable: boolean;
}

function npmAliasSource(rest: string): { readonly registry: boolean; readonly updatable: boolean } {
  if (PROTOCOL_SCHEME.test(rest)) return { registry: false, updatable: false };
  const match = NPM_ALIAS_REST.exec(rest);
  if (match === null) return { registry: false, updatable: false };
  const target = match[1];
  if (target === undefined) return { registry: true, updatable: true };
  const registry = !/[\\/]/.test(target) && !PROTOCOL_SCHEME.test(target);
  return { registry, updatable: registry };
}

function registrySpecUpdatable(trimmed: string): boolean {
  if (PROTOCOL_SCHEME.test(trimmed)) return false;
  if (SCP_LIKE.test(trimmed)) return false;
  if (/[\\/]/.test(trimmed)) return false;
  if (trimmed === '.' || trimmed === '..') return false;
  if (PACKED_ARTIFACT.test(trimmed)) return false;
  return !/\s/.test(trimmed) || /^v?[<>=^~*\d]/.test(trimmed);
}

export function installSpecSourceOf(spec: string): InstallSpecSource {
  const trimmed = spec.trim();
  const prefixed = LOCAL_PREFIX.test(trimmed);
  const bare = prefixed ? trimmed.slice(trimmed.indexOf(':') + 1) : trimmed;
  if (PACKED_ARTIFACT.test(bare)) {
    const localPath = prefixed || LOCAL_PATH.test(trimmed) ? bare : undefined;
    return {
      kind: 'packed',
      ...(localPath === undefined ? {} : { localPath }),
      direct: true,
      registry: false,
      updatable: false,
    };
  }
  if (prefixed || LOCAL_PATH.test(trimmed)) {
    const localPath = prefixed ? bare : trimmed;
    return {
      kind: 'local',
      ...(localPath === '' ? {} : { localPath }),
      direct: true,
      registry: false,
      updatable: false,
    };
  }
  if (trimmed === '') return { kind: 'registry', direct: false, registry: true, updatable: true };
  if (GIT_SPEC.test(trimmed) || gitAddressOf(trimmed) !== undefined) {
    return { kind: 'git', direct: true, registry: false, updatable: false };
  }
  if (OTHER_DIRECT_SPEC.test(trimmed)) {
    return { kind: 'other', direct: true, registry: false, updatable: false };
  }
  const scheme = SCHEME.exec(trimmed)?.[1]?.toLowerCase();
  if (scheme === 'npm') {
    const alias = npmAliasSource(trimmed.slice('npm:'.length));
    return {
      kind: alias.registry ? 'registry' : 'other',
      direct: false,
      registry: alias.registry,
      updatable: alias.updatable,
    };
  }
  if (scheme !== undefined) {
    return { kind: 'other', direct: false, registry: false, updatable: false };
  }
  return {
    kind: 'registry',
    direct: false,
    registry: true,
    updatable: registrySpecUpdatable(trimmed),
  };
}

export function localSpecPathOf(spec: string): string | undefined {
  const source = installSpecSourceOf(spec);
  return source.kind === 'local' ? source.localPath : undefined;
}


function pathPackageOf(value: string): string | undefined {
  const clean = value.replace(/[?#].*$/u, '').replace(/^path:/iu, '').replace(/\/+$/u, '');
  const parts = clean.split(/[\\/]+/u).filter((part) => part !== '');
  const last = parts[parts.length - 1];
  if (last === undefined) return undefined;
  const parent = parts[parts.length - 2];
  const scoped = parent !== undefined && parent.startsWith('@') ? `${parent}/${last}` : last;
  return scoped === '@' ? undefined : scoped;
}

function gitRepoNameOf(text: string): string | undefined {
  const body = text.replace(/^git\+/iu, '').replace(/^git:/iu, '').replace(/[?#].*$/u, '').replace(/\/+$/u, '');
  const tail = body.slice(Math.max(body.lastIndexOf('/'), body.lastIndexOf(':')) + 1);
  const name = tail.replace(/\.git$/iu, '');
  return name === '' || name.startsWith('@') ? undefined : name;
}

export function installSpecPackageOf(spec: string): string | undefined {
  const text = spec.trim();
  if (text === '' || /\s/u.test(text)) return undefined;
  const gitPath = gitInstallPackageOf(text);
  if (gitPath !== undefined) return gitPath;
  if (/^path:/iu.test(text)) {
    const raw = text.slice('path:'.length).replace(/^\/+/, '');
    const trimmed = raw.startsWith('artifacts/') ? raw.slice('artifacts/'.length) : raw;
    const parts = trimmed.replace(/\/+$/u, '').split('/').filter((part) => part !== '');
    const last = parts[parts.length - 1];
    if (last === undefined || last === '.') return undefined;
    const parent = parts[parts.length - 2];
    return parent !== undefined && parent.startsWith('@') ? `${parent}/${last}` : last;
  }
  const source = installSpecSourceOf(text);
  if (source.kind === 'git') return gitRepoNameOf(text);
  if (source.kind === 'local') return pathPackageOf(source.localPath ?? text);
  if (source.kind === 'packed') {
    return pathPackageOf(source.localPath ?? text)?.replace(/\.(?:tgz|tar\.gz|tar)$/iu, '');
  }
  const body = text.replace(/^npm:/iu, '');
  if (/^@[^/@\s]+\/[^@\s]+$|^[^@/\s]+$/u.test(body)) return body;
  if (body.startsWith('@')) {
    const at = body.lastIndexOf('@');
    const slash = body.lastIndexOf('/');
    return at > slash && at > 0 ? body.slice(0, at) : body;
  }
  const lastAt = body.lastIndexOf('@');
  if (lastAt > 0) return body.slice(0, lastAt);
  if (source.kind === 'other') return pathPackageOf(text)?.replace(/\.(?:tgz|tar\.gz|tar)$/iu, '');
  return body;
}

export function marketPackageNameOf(spec: string): string {
  return installSpecPackageOf(spec) ?? spec.trim();
}
