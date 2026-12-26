import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import type { DshContextMenuTarget, DshMenuActionView, WorkspaceId } from '@dsh-workbench/shared';
import { deleteTargetOf } from '../workspace-menu/workspace-menu';

interface RegistryAction {
  readonly id: string;
  readonly label: string;
  readonly afterContent?: boolean;
  readonly run?: () => void;
}

interface RegistryContribution {
  readonly id: string;
  readonly target: string;
  readonly order: number;
  resolve(target: unknown, signal: AbortSignal): readonly RegistryAction[];
}

interface RegistryResolution {
  readonly source: { getSnapshot(): readonly DshMenuActionView[] };
  readonly ready: Promise<void>;
  dispose(): void;
}

interface Registry {
  register(input: RegistryContribution): () => void;
  resolve(target: DshContextMenuTarget): RegistryResolution;
}

interface RegistryConstructor {
  new (failed: (message?: string) => void): Registry;
}

const sharedRequire = createRequire(new URL('../../../../../../shared/package.json', import.meta.url));
const registryPath = sharedRequire.resolve('@deepseek-ai/dsh-client-ui-context-menu/src/client/registry.ts');

async function registryOf(): Promise<Registry> {
  const loaded = (await import(registryPath)) as { MenuRegistry: RegistryConstructor };
  return new loaded.MenuRegistry(() => {});
}

describe('工作区菜单删除项：对真实 dsh context menu 包的集成断言', () => {
  it('★ 真实 registry 组合出 workspace.delete/delete，删除项序号与可见主菜单一致', async () => {
    const registry = await registryOf();
    const target: DshContextMenuTarget = {
      kind: 'workspace',
      value: { workspaceId: 'w1' as WorkspaceId, path: '/w/alpha', displayTitle: 'alpha' },
    };
    registry.register({
      id: 'workspace.delete',
      target: 'workspace',
      order: 300,
      resolve: () => [
        {
          id: 'delete',
          label: 'Delete workspace',
          danger: true,
          separatorBefore: true,
          run: () => {},
        },
      ],
    });
    registry.register({
      id: 'workspace.edit',
      target: 'workspace',
      order: 100,
      resolve: () => [{ id: 'edit', label: 'Edit project', run: () => {} }],
    });
    registry.register({
      id: 'workspace.after',
      target: 'workspace',
      order: 50,
      resolve: () => [{ id: 'after', label: 'After', afterContent: true }],
    });
    const resolution = registry.resolve(target);
    await resolution.ready;
    const views = resolution.source.getSnapshot();

    expect(views.map((view) => view.id)).toEqual([
      'workspace.after/after',
      'workspace.edit/edit',
      'workspace.delete/delete',
    ]);
    expect(deleteTargetOf(views)).toEqual({ label: 'Delete workspace', index: 1 });
    resolution.dispose();
  });

  it('★ 动作视图里按 id 认删除，同名标签不参与判断', () => {
    const views: readonly DshMenuActionView[] = [
      { id: 'workspace.copy/copy', label: 'Delete workspace' },
      { id: 'workspace.delete/delete', label: 'Delete workspace' },
    ];
    expect(deleteTargetOf(views)).toEqual({ label: 'Delete workspace', index: 1 });
  });
});
