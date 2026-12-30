import type { DshWorkspaceRecord, DshWorkspaceRegistry } from '@dsh-workbench/shared/host-internal/base';

export function fakeWorkspaceRegistry(...records: readonly DshWorkspaceRecord[]): DshWorkspaceRegistry {
  const mainDirectory = (id: string): string => id.replace(/^env:/u, '');
  const registry = {
    create: async () => undefined,
    resolveByPath: async (dir: string) => records.find((record) => mainDirectory(record.defaultEnvironmentId) === dir),
    environments: { mainDirectory },
  };
  return registry as unknown as DshWorkspaceRegistry;
}

export function fakeWorkspace(path: string, title = '工坊'): DshWorkspaceRecord {
  return { id: `workspace:${path}`, defaultEnvironmentId: `env:${path}`, title } as unknown as DshWorkspaceRecord;
}
