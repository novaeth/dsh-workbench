import { messageOf, LOG_PREFIX } from '@dsh-workbench/shared';
import { createRuntimeSlot } from '@/kernel/client/runtime-slot';
export interface EntryIssue {
  readonly label: string;
  readonly message: string;
}

interface BootScope {
  readonly __DSH_BOOT__?: { readonly release?: { readonly version?: unknown } | undefined } | undefined;
}

export function reasonOf(error: unknown): string {
  return messageOf(error);
}

export function runtimeVersionOf(scope: unknown = globalThis): string | undefined {
  const boot = (scope as BootScope | undefined)?.__DSH_BOOT__;
  const version = boot?.release?.version;
  return typeof version === 'string' && version !== '' ? version : undefined;
}

export function entryReportLine(
  kind: '失败' | '跳过',
  label: string,
  reason: string,
  version: string | undefined = runtimeVersionOf(),
): string {
  const fields = version === undefined ? [label, reason] : [label, version, reason];
  return `${LOG_PREFIX} 客户端入口${kind}：${fields.join(' / ')}`;
}

export interface EntryReportRuntime {
  remember(kind: '失败' | '跳过', label: string, error: unknown, version?: string | undefined): string;
  issues(): readonly EntryIssue[];
  dispose(): void;
}

export function createEntryReportRuntime(): EntryReportRuntime {
  const issues: EntryIssue[] = [];
  return {
    remember: (kind, label, error, version) => {
      const message = entryReportLine(kind, label, reasonOf(error), version);
      issues.push({ label, message });
      return message;
    },
    issues: () => issues,
    dispose: () => {
      issues.length = 0;
    },
  };
}

const slot = createRuntimeSlot(createEntryReportRuntime());

export function installEntryReportRuntime(runtime: EntryReportRuntime): void {
  slot.install(runtime);
}

export function currentEntryReportRuntime(): EntryReportRuntime {
  return slot.current();
}

export function reportEntrySkip(label: string, error: unknown, version?: string | undefined): void {
  console.warn(currentEntryReportRuntime().remember('跳过', label, error, version));
}

export function reportEntryFailure(label: string, error: unknown, version?: string | undefined): void {
  console.error(currentEntryReportRuntime().remember('失败', label, error, version), error);
}

export function attemptEntry(label: string, step: () => void): boolean {
  try {
    step();
    return true;
  } catch (error) {
    reportEntrySkip(label, error);
    return false;
  }
}

export function guardedEffect(label: string, body: () => (() => void) | undefined): () => void {
  try {
    return body() ?? (() => undefined);
  } catch (error) {
    reportEntrySkip(label, error);
    return () => undefined;
  }
}
