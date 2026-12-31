import type { DshHostContext, DshPluginInstallRequestId, DshPluginManager } from '../../api/dsh.js';
import { generationMatchesInstalled, profileDirOf } from '../supply/install/installed-module.js';
import { generationDirOf } from '../supply/install/module-root.js';
import { reconcileWorkbenchLinks } from '../supply/install/workbench-links.js';
import {
  BUNDLE_APPLICATIONS,
  BUNDLE_CANCELLATIONS,
  BUNDLE_CHANGE_STAGES,
  BUNDLE_FAILURE_KINDS,
  BUNDLE_INSPECT_PROBLEMS,
  BUNDLE_SPEC_KINDS,
  BUNDLE_UPDATE_STEPS,
  BUNDLE_VERSION_PROBLEMS,
  RESTART_REASONS,
} from '../../contract/protocol/bundle-install.js';
import { asRecord, rawText, texts } from '../../contract/guards.js';
import { optionalOf } from '../../lib/optional.js';
import type { BundleManager } from '../adapters/adapter-types.js';
import type {
  BundleChange,
  BundleIncompatible,
  BundleInspection,
  BundleRegistries,
  BundleRegistry,
  BundleRegistryAttempt,
  BundleUpdateOutcome,
  BundleUpdateRequest,
  BundleVersionEntry,
  BundleVersionList,
} from '../../contract/protocol/bundle-install.js';

export const PLUGIN_MANAGER_SERVICE = 'pluginManager';

function recordOrNull(raw: unknown): Record<string, unknown> | null {
  return asRecord(raw) ?? null;
}

function pick<T extends string>(allowed: readonly T[], value: unknown): T | undefined {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : undefined;
}

function asRegistry(value: unknown): BundleRegistry | undefined {
  if (value === null) return null;
  return typeof value === 'string' ? value : undefined;
}

function asRegistries(raw: unknown): BundleRegistries | null {
  const record = asRecord(raw);
  if (record === undefined) return null;
  const registry = asRegistry(record.registry);
  if (registry === undefined) return null;
  return {
    registry,
    fallbackRegistries: texts(record.fallbackRegistries),
    resolved: typeof record.resolved === 'string' ? record.resolved : null,
  };
}

function asPackageResult(raw: unknown) {
  const record = asRecord(raw);
  if (record === undefined) return undefined;
  const kind = pick(BUNDLE_FAILURE_KINDS, record.kind);
  return {
    exitCode: typeof record.exitCode === 'number' ? record.exitCode : -1,
    output: rawText(record.output),
    truncated: record.truncated === true,
    logPath: rawText(record.logPath),
    ...(kind === undefined ? {} : { kind }),
  };
}

function asChange(raw: unknown): BundleChange | null {
  const record = recordOrNull(raw);
  if (record === null) return null;
  const application = pick(BUNDLE_APPLICATIONS, record.application);
  const stage = pick(BUNDLE_CHANGE_STAGES, record.stage);
  if (application === undefined || stage === undefined) return null;
  const error = asRecord(record.error);
  const packageResult = asPackageResult(record.packageResult);
  const pendingBuilds = texts(record.pendingBuilds);
  const restartReason = pick(RESTART_REASONS, record.restartReason);
  const failedAt = pick(['registry', 'spec-host'] as const, record.failedAt);
  const bundle = rawText(record.bundle);
  const version = rawText(record.version);
  const errorCode = error === undefined ? '' : rawText(error.code);
  const errorDetail = error === undefined ? '' : rawText(error.diagnostic);
  const incompatible = asIncompatibleList(error?.incompatible);
  return {
    application,
    stage,
    changed: record.changed === true,
    target: rawText(record.target),
    ...optionalOf('bundle', bundle === '' ? undefined : bundle),
    ...optionalOf('version', version === '' ? undefined : version),
    ...optionalOf('errorCode', errorCode === '' ? undefined : errorCode),
    ...optionalOf('errorDetail', errorDetail === '' ? undefined : errorDetail),
    ...optionalOf('incompatible', incompatible.length === 0 ? undefined : incompatible),
    ...optionalOf('packageResult', packageResult),
    ...optionalOf('pendingBuilds', pendingBuilds.length === 0 ? undefined : pendingBuilds),
    ...optionalOf('restartReason', restartReason),
    ...optionalOf('failedAt', failedAt),
  };
}

function asInspection(raw: unknown): BundleInspection | null {
  const record = asRecord(raw);
  if (!record) return null;
  const status = rawText(record.status);
  if (status === 'refused') {
    const problem = pick(BUNDLE_INSPECT_PROBLEMS, record.problem) ?? 'unknown';
    const registries = Array.isArray(record.registries)
      ? record.registries.map(asRegistry).filter((item): item is BundleRegistry => item !== undefined)
      : [];
    return {
      status: 'refused',
      problem,
      reason: rawText(record.reason),
      ...(registries.length === 0 ? {} : { registries }),
    };
  }
  if (status !== 'accepted') return null;
  const kind = pick(BUNDLE_SPEC_KINDS, record.kind);
  const registry = asRegistry(record.registry);
  if (kind === undefined || registry === undefined) return null;
  const name = rawText(record.name);
  const version = rawText(record.version);
  const description = rawText(record.description);
  const host = rawText(record.host);
  const details = Object.entries({ name, version, description, host }).filter(([, value]) => value !== '');
  return {
    status: 'accepted',
    kind,
    bundle: typeof record.bundle === 'boolean' ? record.bundle : null,
    registry,
    ...Object.fromEntries(details),
  };
}

function asRequirementMap(value: unknown): Readonly<Record<string, string>> {
  const record = asRecord(value);
  if (record === undefined) return {};
  const entries: [string, string][] = [];
  for (const [key, raw] of Object.entries(record)) {
    if (typeof raw === 'string') entries.push([key, raw]);
  }
  return Object.fromEntries(entries);
}

function asIncompatible(raw: unknown): BundleIncompatible | undefined {
  const record = asRecord(raw);
  if (record === undefined) return undefined;
  const name = rawText(record.name);
  const version = rawText(record.version);
  const runtimeVersion = rawText(record.runtimeVersion);
  if (name === '' || version === '' || runtimeVersion === '') return undefined;
  return { name, version, runtimeVersion, requirements: asRequirementMap(record.requirements) };
}

function asIncompatibleList(raw: unknown): BundleIncompatible[] {
  if (!Array.isArray(raw)) return [];
  const rows: BundleIncompatible[] = [];
  for (const item of raw) {
    const entry = asIncompatible(item);
    if (entry !== undefined) rows.push(entry);
  }
  return rows;
}

function asRegistryAttempt(raw: unknown): BundleRegistryAttempt | undefined {
  const record = asRecord(raw);
  if (record === undefined) return undefined;
  const registry = asRegistry(record.registry);
  if (registry === undefined) return undefined;
  const problem = pick(BUNDLE_VERSION_PROBLEMS, record.problem);
  const reason = rawText(record.reason);
  return {
    registry,
    ...(problem === undefined ? {} : { problem }),
    ...(reason === '' ? {} : { reason }),
  };
}

function asRegistryAttempts(raw: unknown): BundleRegistryAttempt[] {
  if (!Array.isArray(raw)) return [];
  const rows: BundleRegistryAttempt[] = [];
  for (const item of raw) {
    const attempt = asRegistryAttempt(item);
    if (attempt !== undefined) rows.push(attempt);
  }
  return rows;
}

function asVersionEntry(raw: unknown): BundleVersionEntry | null {
  const record = asRecord(raw);
  if (record === undefined) return null;
  const version = rawText(record.version);
  if (version === '') return null;
  const publishedAt = rawText(record.publishedAt);
  const deprecated = rawText(record.deprecated);
  const incompatible = asIncompatible(record.incompatible);
  return {
    version,
    tags: texts(record.tags),
    prerelease: record.prerelease === true,
    bundle: record.bundle === true,
    ...(publishedAt === '' ? {} : { publishedAt }),
    ...(deprecated === '' ? {} : { deprecated }),
    ...(incompatible === undefined ? {} : { incompatible }),
  };
}

function asVersionList(raw: unknown): BundleVersionList | null {
  const record = asRecord(raw);
  if (record === undefined) return null;
  const status = rawText(record.status);
  const attempts = asRegistryAttempts(record.attempts);
  if (status === 'refused') {
    return {
      status: 'refused',
      problem: pick(BUNDLE_VERSION_PROBLEMS, record.problem) ?? 'unknown',
      reason: rawText(record.reason),
      attempts,
    };
  }
  if (status !== 'listed') return null;
  const registry = asRegistry(record.registry);
  const versions: BundleVersionEntry[] = [];
  if (Array.isArray(record.versions)) {
    for (const item of record.versions) {
      const entry = asVersionEntry(item);
      if (entry !== null) versions.push(entry);
    }
  }
  return {
    status: 'listed',
    installed: rawText(record.installed),
    registry: registry ?? null,
    attempts,
    versions,
    omitted: typeof record.omitted === 'number' ? record.omitted : 0,
  };
}

function asUpdateOutcome(raw: unknown): BundleUpdateOutcome | null {
  const record = asRecord(raw);
  if (record === undefined) return null;
  const step = pick(BUNDLE_UPDATE_STEPS, record.step);
  const change = asChange(record.result);
  if (step === undefined || change === null) return null;
  const restore = record.restore === undefined ? null : asChange(record.restore);
  return {
    from: rawText(record.from),
    to: rawText(record.to),
    step,
    change,
    ...(restore === null ? {} : { restore }),
  };
}

function requestOptionsOf(request: {
  readonly registry?: BundleRegistry | undefined;
  readonly requestId?: string | undefined;
}): { registry?: BundleRegistry; requestId?: DshPluginInstallRequestId } {
  return {
    ...(request.registry === undefined ? {} : { registry: request.registry }),
    ...(request.requestId === undefined
      ? {}
      : { requestId: request.requestId as DshPluginInstallRequestId }),
  };
}


export function alignWorkbenchLinks(ctx: DshHostContext, versionDir: string | undefined = generationDirOf(import.meta.url)): void {
  if (versionDir === undefined) return;
  const profileDir = profileDirOf(ctx);
  if (profileDir === null) return;
  if (!generationMatchesInstalled(profileDir, versionDir)) return;
  try {
    reconcileWorkbenchLinks({ profileDir, versionDir });
  } catch {
    return;
  }
}

export function readBundleManager(ctx: DshHostContext): BundleManager | undefined {
  const face = ctx.get(PLUGIN_MANAGER_SERVICE) as DshPluginManager | undefined;
  if (face === undefined) return undefined;
  if (typeof face.installBundle !== 'function' || typeof face.removeBundle !== 'function') return undefined;
  return {
    async registries() {
      if (typeof face.registries !== 'function') return null;
      return asRegistries(await face.registries());
    },
    async inspect(spec, registry) {
      if (typeof face.inspect !== 'function') return null;
      return asInspection(await face.inspect(spec, registry === undefined ? undefined : { registry }));
    },
    async install(request) {
      alignWorkbenchLinks(ctx);
      const options = {
        ...requestOptionsOf(request),
        ...(request.approvedBuilds === undefined ? {} : { approvedBuilds: [...request.approvedBuilds] }),
      };
      return asChange(await face.installBundle?.(request.spec, options));
    },
    async remove(name) {
      alignWorkbenchLinks(ctx);
      return asChange(await face.removeBundle?.(name));
    },
    async setEnabled(name, enabled) {
      if (typeof face.setBundleEnabled !== 'function') return null;
      return asChange(await face.setBundleEnabled(name, enabled));
    },
    async cancel(requestId) {
      if (typeof face.cancelInstall !== 'function') return null;
      return pick(
        BUNDLE_CANCELLATIONS,
        (asRecord(await face.cancelInstall(requestId as DshPluginInstallRequestId)) ?? {}).status,
      ) ?? null;
    },
    async listVersions(name, registry) {
      if (typeof face.listVersions !== 'function') return null;
      return asVersionList(await face.listVersions(name, registry === undefined ? undefined : { registry }));
    },
    async updateBundle(name, version, request: BundleUpdateRequest = {}) {
      if (typeof face.updateBundle !== 'function') return null;
      alignWorkbenchLinks(ctx);
      const options = requestOptionsOf(request);
      return asUpdateOutcome(await face.updateBundle(name, version, options));
    },
    async waitForInstall(requestId) {
      if (typeof face.waitForInstall !== 'function') return null;
      return asChange(await face.waitForInstall(requestId as DshPluginInstallRequestId));
    },
  };
}
