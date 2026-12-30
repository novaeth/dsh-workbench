import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { DshHostContext } from '../../api/dsh.js';
import {
  ADAPTER_SET_API_VERSION,
  SUPPORTED_ADAPTER_API_VERSIONS,
  type AdapterOverride,
  type AdapterSet,
  type CoreAdapterSet,
} from './adapters.js';
import {
  ADAPTER_IDENTITY_TEXT_FIELDS,
  ADAPTER_MEMBERS,
  ADAPTER_METHODS,
  REQUIRED_ADAPTER_MEMBERS,
  SUPPLY_METHODS,
  type AdapterMember,
} from './adapter-shape.js';
import { profileDirOf } from '../supply/install/installed-module.js';
import { isPackageName } from '../data/spec.js';

export interface WorkbenchConfig {
  readonly adapterSet?: string;
}

export type AdapterSetFailure =
  | 'not-configured'
  | 'no-profile'
  | 'malformed'
  | 'not-resolvable'
  | 'import-failed'
  | 'bad-export'
  | 'factory-failed'
  | 'incompatible-version'
  | 'missing-member';

export type AdapterSetLoad =
  | { readonly ok: true; readonly spec: string; readonly set: AdapterOverride }
  | {
      readonly ok: false;
      readonly spec?: string;
      readonly failure: AdapterSetFailure;
      readonly detail: string;
      readonly cause?: unknown;
    };

function memberPresent(value: object, member: AdapterMember): boolean {
  const part = (value as Record<string, unknown>)[member];
  return part !== undefined && part !== null;
}


function methodOf(value: Record<string, unknown>, member: string, method: string): unknown {
  const part = value[member];
  if (typeof part !== 'object' || part === null) return undefined;
  return (part as Record<string, unknown>)[method];
}

function failure(
  failureKind: AdapterSetFailure,
  detail: string,
  spec?: string,
  cause?: unknown,
): AdapterSetLoad {
  return {
    ok: false,
    ...(spec === undefined ? {} : { spec }),
    failure: failureKind,
    detail,
    ...(cause === undefined ? {} : { cause }),
  };
}

function packageDirOf(spec: string, from: string): string | undefined {
  let dir = from;
  for (;;) {
    const candidate = join(dir, 'node_modules', spec);
    if (existsSync(join(candidate, 'package.json'))) return candidate;
    const up = dirname(dir);
    if (up === dir) return undefined;
    dir = up;
  }
}

function entryOf(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (typeof value !== 'object' || value === null) return undefined;
  const record = value as Record<string, unknown>;
  for (const key of ['import', 'node', 'module', 'default', 'require']) {
    const found = entryOf(record[key]);
    if (found !== undefined) return found;
  }
  return undefined;
}

function exportsEntryOf(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null) return entryOf(value);
  const record = value as Record<string, unknown>;
  return '.' in record ? entryOf(record['.']) : entryOf(record);
}

function esmEntryUrl(spec: string, profileDir: string): string | undefined {
  const dir = packageDirOf(spec, profileDir);
  if (dir === undefined) return undefined;
  let pkg: Record<string, unknown>;
  try {
    pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as Record<string, unknown>;
  } catch {
    return undefined;
  }
  const main = typeof pkg['main'] === 'string' ? pkg['main'] : undefined;
  const module = typeof pkg['module'] === 'string' ? pkg['module'] : undefined;
  const entry = exportsEntryOf(pkg['exports']) ?? module ?? main ?? 'index.js';
  const file = join(dir, entry);
  return existsSync(file) ? pathToFileURL(file).href : undefined;
}

function resolveFromProfile(spec: string, profileDir: string): string | undefined {
  const esm = esmEntryUrl(spec, profileDir);
  if (esm !== undefined) return esm;
  const parent = pathToFileURL(join(profileDir, 'package.json')).href;
  try {
    return pathToFileURL(createRequire(parent).resolve(spec)).href;
  } catch {
    return undefined;
  }
}

function versionOf(value: Record<string, unknown>): number | undefined {
  const version = value['apiVersion'];
  return typeof version === 'number' && Number.isInteger(version) ? version : undefined;
}

export function validateAdapterSet(value: unknown, spec: string): AdapterSetLoad {
  if (typeof value !== 'object' || value === null) {
    return failure('missing-member', `${spec} 的 createAdapterSet(ctx) 没回一个对象`, spec);
  }
  const record = value as Record<string, unknown>;
  const version = versionOf(record);
  if (version === undefined || !SUPPORTED_ADAPTER_API_VERSIONS.includes(version)) {
    return failure(
      'incompatible-version',
      `${spec} 的适配器协议版本是 ${String(record['apiVersion'])}，工作台只认 v${ADAPTER_SET_API_VERSION}；v1 集合要补 data.plan 与 data.submitPlan 并升到 v2`,
      spec,
    );
  }
  const missing: string[] = [];
  for (const field of ADAPTER_IDENTITY_TEXT_FIELDS) {
    const value = record[field];
    if (typeof value !== 'string' || value.trim() === '') missing.push(field);
  }
  let provided = 0;
  for (const member of ADAPTER_MEMBERS) {
    const part = record[member];
    if (part === undefined || part === null) continue;
    provided += 1;
    if (typeof part !== 'object') {
      missing.push(member);
      continue;
    }
    if (member === 'supply') {
      const supply = part as Record<string, unknown>;
      for (const side of ['env', 'modules'] as const) {
        const nested = supply[side];
        if (typeof nested !== 'object' || nested === null) {
          missing.push(`supply.${side}`);
          continue;
        }
        for (const method of SUPPLY_METHODS[side]) {
          if (typeof (nested as Record<string, unknown>)[method] !== 'function') {
            missing.push(`supply.${side}.${method}`);
          }
        }
      }
      continue;
    }
    for (const method of ADAPTER_METHODS[member]) {
      if (typeof methodOf(record, member, method) !== 'function') missing.push(`${member}.${method}`);
    }
  }
  if (missing.length > 0) {
    const hint = missing.includes('data.submitPlan')
      ? '（适配器集合要补写计划 data.submitPlan）'
      : missing.includes('data.plan')
        ? '（适配器集合要补多跳读取 data.plan）'
        : '';
    return failure('missing-member', `${spec} 少了 ${missing.join(' / ')}${hint}`, spec);
  }
  if (provided === 0) {
    return failure('missing-member', `${spec} 没有覆盖任何适配器成员；至少给一个端口（data / supply / runtime 等）`, spec);
  }
  return { ok: true, spec, set: record as unknown as AdapterOverride };
}

export async function loadAdapterSet(
  ctx: DshHostContext,
  spec: string | undefined,
): Promise<AdapterSetLoad> {
  const wanted = typeof spec === 'string' ? spec.trim() : spec === undefined ? '' : String(spec).trim();
  if (wanted === '') return failure('not-configured', '没有配置 adapterSet');
  const profileDir = profileDirOf(ctx);
  if (profileDir === null) return failure('no-profile', '找不到 profile 目录，无法从 profile 解析适配器集合', wanted);
  if (!isPackageName(wanted)) {
    return failure('malformed', `适配器集合要写包名（如 @acme/adapters-set），收到 ${JSON.stringify(wanted)}`, wanted);
  }

  const url = resolveFromProfile(wanted, profileDir);
  if (url === undefined) {
    return failure('not-resolvable', `在 profile 里解析不到 ${wanted}，先把它装进这个 profile`, wanted);
  }

  let mod: Record<string, unknown>;
  try {
    mod = (await import(url)) as Record<string, unknown>;
  } catch (error) {
    return failure('import-failed', `${wanted} 的入口没加载成：${String(error)}`, wanted, error);
  }

  const factory = mod['createAdapterSet'] ?? mod['default'];
  if (typeof factory !== 'function') {
    return failure('bad-export', `${wanted} 没导出 createAdapterSet(ctx)，导出键：${Object.keys(mod).join(', ')}`, wanted);
  }

  let value: Record<string, unknown>;
  try {
    const raw: unknown = await factory(ctx);
    if (typeof raw !== 'object' || raw === null) {
      return failure('missing-member', `${wanted} 的 createAdapterSet(ctx) 没回一个对象`, wanted);
    }
    value = raw as Record<string, unknown>;
  } catch (error) {
    return failure('factory-failed', `${wanted} 的 createAdapterSet(ctx) 抛了：${String(error)}`, wanted, error);
  }

  return validateAdapterSet(value, wanted);
}

export function overlayAdapterSet(defaults: AdapterSet, overrides: AdapterOverride): AdapterSet {
  return {
    ...defaults,
    ...definedMembersOf(overrides),
    apiVersion: overrides.apiVersion,
    id: overrides.id,
    version: overrides.version,
  };
}

function definedMembersOf(overrides: AdapterOverride): Partial<AdapterSet> {
  const picked: Record<string, unknown> = {};
  for (const member of ADAPTER_MEMBERS) {
    const value = overrides[member];
    if (value !== undefined && value !== null) picked[member] = value;
  }
  return picked as Partial<AdapterSet>;
}

export function withDefaultAdapterSet(defaults: AdapterSet, loaded: AdapterSetLoad): AdapterSet {
  if (!loaded.ok) return defaults;
  return overlayAdapterSet(defaults, loaded.set);
}

function isFullAdapterSet(value: AdapterOverride): value is AdapterSet {
  const candidate = value as unknown as Record<string, unknown>;
  return REQUIRED_ADAPTER_MEMBERS.every((member) => typeof candidate[member] === 'object' && candidate[member] !== null);
}

export interface AdapterSetResolution {
  readonly set: AdapterSet;
  readonly load: AdapterSetLoad;
  readonly usedDefaults: boolean;
  readonly defaulted: readonly AdapterMember[];
}

export async function resolveAdapterSet(
  ctx: DshHostContext,
  spec: string | undefined,
  makeDefaults: () => Promise<AdapterSet>,
): Promise<AdapterSetResolution> {
  const load = await loadAdapterSet(ctx, spec);
  if (load.ok && isFullAdapterSet(load.set)) {
    return { set: load.set, load, usedDefaults: false, defaulted: [] };
  }
  const defaults = await makeDefaults();
  const set = withDefaultAdapterSet(defaults, load);
  if (set.data !== defaults.data) defaults.data.dispose?.();
  const defaulted = load.ok
    ? ADAPTER_MEMBERS.filter((member) => !memberPresent(load.set, member))
    : [...ADAPTER_MEMBERS];
  return { set, load, usedDefaults: true, defaulted };
}

export type { AdapterOverride, AdapterSet, CoreAdapterSet };