import { describe, expect, it } from 'vitest';
import type { ReadEntry } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { ModuleVersion, WorkbenchVersion } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type { InstalledPlugin } from '@/shared/api/installed-plugins';
import {
  checkDoneOf,
  checkPartsOf,
  checkProgressOf,
  checkTotalOf,
} from '../../market/market-sections/market-check-progress';

const read = (over: Partial<ReadEntry>): ReadEntry =>
  ({
    readId: 'r',
    purpose: 'check',
    scope: { mode: 'all' },
    status: 'running',
    startedAt: 1,
    ...over,
  }) as ReadEntry;

const module = (over: Partial<ModuleVersion> = {}): ModuleVersion => ({
  unit: 'm',
  pkg: '@a/m',
  installed: '1.0.0',
  ...over,
});

const plugin = (over: Partial<InstalledPlugin> = {}): InstalledPlugin => ({ pkg: '@a/p', ...over });

const workbench = (over: Partial<WorkbenchVersion> = {}): WorkbenchVersion => ({
  pkg: '@dsh-workbench/core',
  installed: '1.0.0',
  ...over,
});

describe('检查进度聚合', () => {
  it('分母把工作台也算一格；本地或坏掉的工作台不算', () => {
    expect(checkTotalOf([module(), module({ local: true })], [plugin(), plugin({ local: true })], workbench())).toBe(3);
    expect(checkTotalOf([], [], undefined)).toBe(0);
    expect(checkTotalOf([], [], workbench({ local: true }))).toBe(0);
    expect(checkTotalOf([], [], workbench({ broken: true, installed: '' }))).toBe(0);
    expect(checkTotalOf([], [], workbench({ installed: '' }))).toBe(0);
  });

  it('工作台探完才记一格；模块那趟还在飞时不提前加', () => {
    expect(checkDoneOf(4, workbench(), true)).toBe(4);
    expect(checkDoneOf(4, workbench(), false)).toBe(5);
    expect(checkDoneOf(4, workbench({ local: true }), false)).toBe(4);
    expect(checkDoneOf(4, undefined, false)).toBe(4);
  });

  it('模块/插件各取最新一条，合计是两段之和', () => {
    const progress = checkPartsOf(
      [
        read({ readId: 'old', startedAt: 1, progress: { kind: 'targets', done: 0, total: 2, stage: 'check', part: 'modules', at: 1 } }),
        read({ readId: 'new', startedAt: 5, progress: { kind: 'targets', done: 3, total: 7, stage: 'check', part: 'modules', at: 5 } }),
        read({ readId: 'plugin', startedAt: 3, progress: { kind: 'targets', done: 1, total: 2, stage: 'check', part: 'plugins', at: 3 } }),
      ],
      10,
    );

    expect(progress.modules).toMatchObject({ done: 3, total: 7 });
    expect(progress.plugins).toMatchObject({ done: 1, total: 2 });
    expect(progress.all).toMatchObject({ done: 4, total: 9, stage: 'check' });
  });

  it('完成的分段也保留，头部的分母不缩水', () => {
    const progress = checkPartsOf(
      [
        read({ status: 'completed', progress: { kind: 'targets', done: 2, total: 2, stage: 'check', part: 'modules', at: 1 } }),
        read({ status: 'completed', progress: { kind: 'targets', done: 2, total: 2, stage: 'check', part: 'plugins', at: 2 } }),
      ],
      10,
    );

    expect(progress.modules).toMatchObject({ done: 2, total: 2 });
    expect(progress.plugins).toMatchObject({ done: 2, total: 2 });
    expect(progress.all).toMatchObject({ done: 4, total: 4 });
  });

  it('只认带分段的检查读', () => {
    expect(
      checkPartsOf(
        [
          read({ status: 'completed' }),
          read({ purpose: 'global' }),
          read({ progress: undefined }),
          read({ progress: { kind: 'targets', done: 1, total: 2, stage: 'check', at: 1 } }),
        ],
        10,
      ),
    ).toEqual({});
  });

  it('完整计数模型：eligible / 工作台计入 / done / total / parts', () => {
    const parts = {
      modules: { kind: 'targets' as const, done: 2, total: 3, stage: 'check' as const, at: 1 },
      plugins: { kind: 'targets' as const, done: 1, total: 2, stage: 'check' as const, at: 1 },
      all: { kind: 'targets' as const, done: 3, total: 5, stage: 'check' as const, at: 1 },
    };
    const counted = checkProgressOf({
      modules: [module(), module({ local: true })],
      plugins: [plugin(), plugin({ local: true })],
      workbench: workbench(),
      parts,
      modulesChecking: false,
    });
    expect(counted).toEqual({ done: 4, total: 3, workbenchCounted: true, parts });
    expect(
      checkProgressOf({
        modules: [module()],
        plugins: [plugin()],
        workbench: workbench(),
        parts,
        modulesChecking: true,
      }).done,
    ).toBe(3);
    expect(
      checkProgressOf({ modules: [], plugins: [], workbench: workbench({ broken: true }), parts }).workbenchCounted,
    ).toBe(false);
  });
});
