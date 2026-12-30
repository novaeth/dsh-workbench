import { describe, expect, it } from 'vitest';
import type {
  DshHostContext,
  DshToolRunContext,
  DshWorkspaceRecord,
} from '@dsh-workbench/shared/host-internal/base';
import { unitAmong, unitPickOf, unitRequiredText, workspaceOf } from '../diy/diy-units';

describe('DIY 单元清册：选单与缺失文案', () => {
  it('★ 未给标识时，只有一个单元才替你选', () => {
    expect(unitPickOf(['demo'], '')).toBe('demo');
    expect(unitPickOf(['a', 'b'], '')).toBe('');
    expect(unitPickOf([], '')).toBe('');
  });

  it('★ 给了标识就用它，不改写', () => {
    expect(unitPickOf(['a', 'b'], 'b')).toBe('b');
    expect(unitPickOf(['a'], 'b')).toBe('b');
  });

  it('★ 缺单元时的文案只在这一处产生：空清单也说得清', () => {
    expect(unitRequiredText([])).toBe('需要一个 unit（已安装的：（空））');
    expect(unitRequiredText(['a', 'b'])).toBe('需要一个 unit（已安装的：a, b）');
  });

  it('★ 按名取清单里的单元；找不到时说出现有的标识', () => {
    const units = [{ unit: 'demo', name: 'Demo', description: '', dir: '/w/demo', installed: true }];

    expect(unitAmong(units, { unit: 'demo' })).toBe(units[0]);
    expect(() => unitAmong(units, { unit: 'nope' })).toThrow(
      '当前会话没有模块标识为「nope」的模块（现有：demo）',
    );
  });
});

describe('DIY 落在这条会话登记的工作区上（不猜、不回落到工坊）', () => {
  const root = '/Users/x/项目/modules-repo';

  function ctxOf(record: DshWorkspaceRecord | undefined): DshHostContext {
    return {
      get: (name: string) =>
        name === 'workspaceRegistry'
          ? {
              resolveByPath: async (dir: string) => {
                if (record !== undefined && dir === record.defaultEnvironmentId) return record;
                throw new Error(`ENOENT: ${dir}`);
              },
              environments: { mainDirectory: (id: string) => id },
            }
          : undefined,
    } as unknown as DshHostContext;
  }

  function execAt(cwd: string): DshToolRunContext {
    return { agent: { session: { header: { cwd } } } } as unknown as DshToolRunContext;
  }

  it('★★ 取会话登记的根 —— cwd 在子目录里也落到工作区根', async () => {
    const ctx = ctxOf({ id: 'w1', defaultEnvironmentId: root, title: 'modules-repo' } as unknown as DshWorkspaceRecord);

    expect(await workspaceOf(ctx, execAt(`${root}/packages/module-inventory`))).toEqual({ root, title: 'modules-repo' });
  });

  it('★ 登记表里没有这条会话的根就如实拒，话说清要先选一个工作区', async () => {
    const ctx = ctxOf(undefined);

    await expect(workspaceOf(ctx, execAt('/Users/x/项目/没登记'))).rejects.toThrow(/登记工作区[\s\S]*选择一个工作区/);
  });

  it('★ 有会话 id：按会话归属解析，cwd 不在任何文件夹时回退会话工作目录', async () => {
    const record = {
      id: 'w1',
      defaultEnvironmentId: 'env-1',
      title: 'modules-repo',
      sessionIds: ['s1'],
    } as unknown as DshWorkspaceRecord;
    const registry = {
      list: () => [record],
      resolveBySession: (sessionId: string) => (sessionId === 's1' ? record : undefined),
      resolveByPath: async () => {
        throw new Error('not a main directory');
      },
      environments: {
        mainDirectory: () => '/Users/x/项目/main',
        get: () => undefined,
        require: () => {
          throw new Error('no environment');
        },
      },
    };
    const ctx = {
      get: (name: string) => (name === 'workspaceRegistry' ? registry : undefined),
    } as unknown as DshHostContext;
    const exec = {
      agent: { session: { id: 's1', header: { cwd: '/Users/x/项目/legacy' } } },
    } as unknown as DshToolRunContext;

    expect(await workspaceOf(ctx, exec)).toEqual({ root: '/Users/x/项目/legacy', title: 'modules-repo' });
  });
});
