import { describe, expect, it } from 'vitest';
import { WORKSPACE_FOLDERS_ROUTE, type WorkspaceFolderPathsPayload } from '../protocol/workspace-folders.js';

describe('workspace-folders 契约', () => {
  it('路由 id 固定', () => {
    expect(WORKSPACE_FOLDERS_ROUTE).toBe('workspace-folders');
  });

  it('载荷携带每个环境的文件夹列表，ok 可省略', () => {
    const entries = [{ environmentId: 'env-1', folders: ['/work/main', '/work/lib'] }] as const;
    const withoutOk: WorkspaceFolderPathsPayload = { environments: entries };
    const withOk: WorkspaceFolderPathsPayload = { ok: true, environments: entries };

    expect(withoutOk.environments.map((entry) => entry.environmentId)).toEqual(['env-1']);
    expect(withOk.ok).toBe(true);
    expect(withOk.environments[0]?.folders).toEqual(['/work/main', '/work/lib']);
  });
});
