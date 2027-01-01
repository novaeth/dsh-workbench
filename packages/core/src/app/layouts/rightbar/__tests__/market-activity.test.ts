import { describe, expect, it } from 'vitest';
import type {
  ActivityEntry,
  ActivityKind,
  ActivityStatus,
  MarketSnapshot,
  ReadEntry,
  RestartRequired,
} from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { ClientFacts, MarketViewSnapshot } from '../../market/market-rows/market-display';
import type { MarketRow } from '../../market/market-rows/market-row-types';
import { deriveMarketDisplay } from '../../market/market-rows/market-display';
import { displayOfPending } from './display-fixture';
import { marketDotOf } from '../../market/market-rows/market-rows';
import { rowOf as baseRowOf } from '../../market/__tests__/row-fixture';

const client = (sessionStartedAt: number, rowTargets?: ReadonlySet<string>): ClientFacts => ({
  ...(rowTargets === undefined ? {} : { rowTargets }),
  clientSessionStartedAt: sessionStartedAt,
});

const write = (
  status: ActivityStatus,
  startedAt: number,
  requestId = 'r1',
  kind: ActivityKind = 'installing',
): ActivityEntry => ({ requestId, target: 'unit:a', kind, status, landing: 'roster', startedAt });

const read = (entry: ReadEntry): ReadEntry => entry;

const rowOf = (id: string, state: MarketRow['state']): MarketRow =>
  baseRowOf({ id, titleKey: id, state });

const snapshot = (parts: {
  readonly activity?: readonly ActivityEntry[];
  readonly reads?: readonly ReadEntry[];
  readonly restartRequired?: readonly RestartRequired[];
  readonly serverNow?: number;
  readonly selfUpdate?: MarketSnapshot['facts']['selfUpdate'];
  readonly capabilities?: MarketSnapshot['facts']['capabilities'];
}): MarketSnapshot => ({
  revision: 1,
  epoch: 'e1',
  serverNow: parts.serverNow ?? 100,
  facts: {
    installed: [],
    versions: [],
    plugins: [],
    workbenchVersion: null,
    selfUpdate: parts.selfUpdate ?? null,
    capabilities: parts.capabilities ?? null,
  },
  activity: parts.activity ?? [],
  reads: parts.reads ?? [],
  restartRequired: parts.restartRequired ?? [],
});

const run = (parts: Parameters<typeof snapshot>[0]): MarketViewSnapshot => ({
  ...snapshot(parts),
});

describe('market activity slice', () => {
  it('★ 动作刚成功、确认读还在跑 → 行停在「确认中」，不闪回动作前的旧状态', () => {
    const display = deriveMarketDisplay({ snapshot: run({
        activity: [write('succeeded', 20, 'r2')],
        reads: [
          read({
            readId: 'read1',
            purpose: 'verification',
            scope: { mode: 'targets', targets: ['unit:a'] },
            status: 'running',
            startedAt: 21,
          }),
        ],
      }), facts: client(0), rows: [rowOf('a', 'outdated')] });

    expect(display.progress.get('unit:a')?.phase).toBe('confirming');
    expect(display.terminal.has('unit:a')).toBe(false);
  });

  it('★ 动作成功、也没有待确认的读 → 照旧落终态', () => {
    const display = deriveMarketDisplay({ snapshot: run({ activity: [write('succeeded', 20, 'r2')] }), facts: client(0) });

    expect(display.terminal.get('unit:a')).toBe('succeeded');
    expect(display.progress.has('unit:a')).toBe(false);
  });

  it('shared:bin 的进度/失败按 origin 挂回发起动作的模块行', () => {
    const row = baseRowOf({ id: 'mod', titleKey: 'mod.mine', state: 'installed' });
    const display = deriveMarketDisplay({ snapshot: run({
        activity: [
          {
            requestId: 'r-bin',
            target: 'shared:bin:gh',
            origin: 'mod',
            kind: 'updating-deps',
            status: 'awaiting-landing',
            landing: 'capability',
            startedAt: 10,
          },
        ],
      }), facts: client(0), rows: [row] });
    expect(display.progress.get('shared:bin:gh')?.requestId).toBe('r-bin');
    expect(display.progress.get('unit:mod')?.requestId).toBe('r-bin');
    expect(display.inProgress.map((one) => one.id)).toContain('mod');

    const failed = deriveMarketDisplay({ snapshot: run({
        activity: [
          {
            requestId: 'r-bin',
            target: 'shared:bin:gh',
            origin: 'mod',
            kind: 'updating-deps',
            status: 'failed',
            landing: 'capability',
            failureCode: 'write-failed',
            startedAt: 10,
          },
        ],
      }), facts: client(0), rows: [row] });
    expect(failed.failures[0]?.id).toBe('mod');
    expect(failed.terminal.get('unit:mod')).toBe('failed');
  });

  it('★ 失败带上命令与真实退出码，输出用原始输出（不是把那句文案再抄一遍）', () => {
    const failed = deriveMarketDisplay({ snapshot: run({
        activity: [
          {
            requestId: 'r-libs',
            target: 'shared:lib:opencli-workflow',
            origin: 'argocd',
            kind: 'updating-deps',
            status: 'failed',
            landing: 'shared',
            failureCode: 'write-failed',
            failure: '命令失败（退出码 1）。请查看下面的安装输出定位原因，再重试安装。',
            failureCommand: "pnpm add --dir /w/libs 'opencli-workflow@1.1.35'",
            failureExitCode: 1,
            failureOutput: 'ERR_SQLITE_ERROR unable to open database file',
            startedAt: 10,
          },
        ],
      }), facts: client(0), rows: [rowOf('argocd', 'outdated')] });

    const failure = failed.failures[0];
    expect(failure?.command).toBe("pnpm add --dir /w/libs 'opencli-workflow@1.1.35'");
    expect(failure?.exitCode).toBe(1);
    expect(failure?.detail).toBe('ERR_SQLITE_ERROR unable to open database file');
    expect(failure?.message).toContain('命令失败');
  });

  it('★ 旧记录只有文案时不再把它当输出重复一遍（卡片不展开那截）', () => {
    const failed = deriveMarketDisplay({ snapshot: run({
        activity: [
          {
            requestId: 'r-old',
            target: 'shared:lib:x',
            origin: 'argocd',
            kind: 'updating-deps',
            status: 'failed',
            landing: 'shared',
            failureCode: 'write-failed',
            failure: '命令失败（退出码 1）。',
            startedAt: 10,
          },
        ],
      }), facts: client(0), rows: [rowOf('argocd', 'outdated')] });

    expect(failed.failures[0]?.detail).toBeUndefined();
    expect(failed.failures[0]?.exitCode).toBeUndefined();
  });

  it('★ 旧记录里那句「展开下面的输出」不再留着（没有输出就不许它许诺）', () => {
    const failed = deriveMarketDisplay({ snapshot: run({
        activity: [
          {
            requestId: 'r-legacy',
            target: 'shared:lib:x',
            origin: 'argocd',
            kind: 'updating-deps',
            status: 'failed',
            landing: 'shared',
            failureCode: 'write-failed',
            failure: '命令失败（退出码 1）。请展开下面的输出定位原因，再重试安装。',
            startedAt: 10,
          },
        ],
      }), facts: client(0), rows: [rowOf('argocd', 'outdated')] });

    expect(failed.failures[0]?.message).toBe('命令失败（退出码 1）。');
    expect(failed.failures[0]?.detail).toBeUndefined();
  });

  it('★ dsh 判了「不兼容」的行不被「刚装完」的过渡态盖成「正在检测」', () => {
    const display = deriveMarketDisplay({ snapshot: run({ activity: [write('succeeded', 10)] }), facts: client(0), rows: [rowOf('a', 'blocked')] });
    const row = display.marketRows.find((one) => one.id === 'a');
    expect(row?.state).toBe('blocked');
  });

  it('★ 自更新失败的机器码不上面：卡里用日志尾，不是 incomplete', () => {
    const display = deriveMarketDisplay({ snapshot: run({
        activity: [
          {
            requestId: 'w1',
            target: 'workbench:self',
            kind: 'updating',
            status: 'failed',
            landing: 'workbench',
            failureCode: 'write-failed',
            failure: 'incomplete',
            startedAt: 10,
          },
        ],
        selfUpdate: {
          state: 'failed',
          at: '2026-10-23T01:00:00.000Z',
          tail: '装这一版没成 / ERR_PNPM_FIXTURE',
        },
      }), facts: client(0), rows: [rowOf('workbench:self', 'outdated')] });

    expect(display.failures[0]?.message).toBe('');
    expect(display.failures[0]?.detail).toBe('装这一版没成 / ERR_PNPM_FIXTURE');
    expect(display.failures[0]?.code).toBe('write-failed');
  });

  it('★ 自更新失败但没留下日志：不拿机器码凑数', () => {
    const display = deriveMarketDisplay({ snapshot: run({
        activity: [
          {
            requestId: 'w2',
            target: 'workbench:self',
            kind: 'updating',
            status: 'failed',
            landing: 'workbench',
            failureCode: 'write-failed',
            failure: 'incomplete',
            startedAt: 10,
          },
        ],
        selfUpdate: { state: 'failed', at: '2026-10-23T01:00:00.000Z' },
      }), facts: client(0), rows: [rowOf('workbench:self', 'outdated')] });

    expect(display.failures[0]?.message).toBe('');
    expect(display.failures[0]?.detail).toBeUndefined();
  });

  it('★ 自更新失败但没留下日志：journal 里那句原因进详情，不再只剩「更新失败」', () => {
    const display = deriveMarketDisplay({ snapshot: run({
        activity: [
          {
            requestId: 'w3',
            target: 'workbench:self',
            kind: 'updating',
            status: 'failed',
            landing: 'workbench',
            failureCode: 'write-failed',
            failure: '源上已有 @dsh-workbench/core@0.1.19，但这次发布还不完整：bundle 在这个版本上仍然拉不到。',
            startedAt: 10,
          },
        ],
      }), facts: client(0), rows: [rowOf('workbench:self', 'outdated')] });

    expect(display.failures[0]?.detail).toContain('发布还不完整');
  });

  it('★ 自更新失败：日志尾与原因同时留在详情里，谁也不挤掉谁', () => {
    const display = deriveMarketDisplay({ snapshot: run({
        activity: [
          {
            requestId: 'w4',
            target: 'workbench:self',
            kind: 'updating',
            status: 'failed',
            landing: 'workbench',
            failureCode: 'write-failed',
            failure: 'switch 失败：EBUSY',
            startedAt: 10,
          },
        ],
        selfUpdate: { state: 'failed', at: '2026-10-23T01:00:00.000Z', tail: '装这一版没成 / ERR_PNPM_FIXTURE' },
      }), facts: client(0), rows: [rowOf('workbench:self', 'outdated')] });

    const detail = display.failures[0]?.detail ?? '';
    expect(detail).toContain('EBUSY');
    expect(detail).toContain('ERR_PNPM_FIXTURE');
  });

  it('插件 removal 终态后行消失，文件 kept 也不留行', () => {
    const row = baseRowOf({
      id: 'plugin:@p/x',
      titleKey: '@p/x',
      kind: 'plugin',
      pkg: '@p/x',
      state: 'installed',
    });
    const display = deriveMarketDisplay({ snapshot: run({
        activity: [
          {
            requestId: 'r1',
            target: 'plugin:@p/x',
            kind: 'removing',
            status: 'succeeded',
            landing: 'plugin',
            startedAt: 10,
            result: 'removed',
          },
        ],
      }), facts: client(0), rows: [row] });
    expect(display.pluginList).toEqual([]);
  });

  it('shows progress while a landing read is still not landed', () => {
    const display = deriveMarketDisplay({ snapshot: run({
        activity: [write('awaiting-landing', 0)],
        reads: [
          read({
            readId: 'read1',
            purpose: 'landing',
            scope: { mode: 'targets', targets: ['unit:a'] },
            status: 'completed',
            outcome: 'not-landed',
            startedAt: 20,
            concludedAt: 30,
          }),
        ],
      }), facts: client(0) });
    expect(display.progress.get('unit:a')?.phase).toBe('awaiting-landing');
    expect(display.terminal.has('unit:a')).toBe(false);
  });

  it('moves to succeeded only when the landing read lands', () => {
    const display = deriveMarketDisplay({ snapshot: run({
        activity: [write('succeeded', 10)],
        reads: [
          read({
            readId: 'read1',
            purpose: 'landing',
            scope: { mode: 'targets', targets: ['unit:a'] },
            status: 'completed',
            outcome: 'landed',
            startedAt: 20,
            concludedAt: 30,
          }),
        ],
      }), facts: client(0) });
    expect(display.progress.has('unit:a')).toBe(false);
    expect(display.terminal.get('unit:a')).toBe('succeeded');
  });

  it('keeps the write on the same path while it is working', () => {
    const display = deriveMarketDisplay({ snapshot: run({ activity: [write('working', 0)] }), facts: client(0) });
    expect(display.progress.get('unit:a')?.phase).toBe('working');
  });

  it('does not use an old completed read as a conclusion after F5', () => {
    const display = deriveMarketDisplay({ snapshot: run({
        reads: [
          read({
            readId: 'read1',
            purpose: 'global',
            scope: { mode: 'all' },
            status: 'completed',
            outcome: 'concluded',
            startedAt: 10,
            concludedAt: 20,
          }),
        ],
      }), facts: client(100) });
    expect(display.readRequest).toEqual({ reason: 'f5', scope: { mode: 'all' } });
  });

  it('★ 一笔 scope=all 的成功读覆盖全量：旧的按目标 stale 不再单独补读', () => {
    const display = deriveMarketDisplay({ snapshot: run({
        reads: [
          read({
            readId: 'stale',
            purpose: 'global',
            scope: { mode: 'targets', targets: ['unit:a'] },
            status: 'completed',
            outcome: 'concluded',
            startedAt: 10,
            concludedAt: 20,
          }),
          read({
            readId: 'fresh',
            purpose: 'global',
            scope: { mode: 'all' },
            status: 'completed',
            outcome: 'concluded',
            startedAt: 30,
            concludedAt: 40,
          }),
        ],
      }), facts: client(30) });

    expect(display.readRequest).toBeNull();
  });

  it('目标级的新读只清它覆盖的那几个目标，别的旧目标照旧补读', () => {
    const display = deriveMarketDisplay({ snapshot: run({
        reads: [
          read({
            readId: 'stale',
            purpose: 'global',
            scope: { mode: 'targets', targets: ['unit:a', 'unit:b'] },
            status: 'completed',
            outcome: 'concluded',
            startedAt: 10,
            concludedAt: 20,
          }),
          read({
            readId: 'fresh',
            purpose: 'global',
            scope: { mode: 'targets', targets: ['unit:a'] },
            status: 'completed',
            outcome: 'concluded',
            startedAt: 30,
            concludedAt: 40,
          }),
        ],
      }), facts: client(30) });

    expect(display.readRequest).toEqual({ reason: 'f5', scope: { mode: 'targets', targets: ['unit:b'] } });
  });

  it('exposes restart-required as a terminal state', () => {
    const display = deriveMarketDisplay({ snapshot: run({
        activity: [write('succeeded', 10)],
        restartRequired: [
          { requestId: 'r1', target: 'unit:a', kind: 'module', state: 'pending', since: 20, reason: 'applied' },
        ],
      }), facts: client(0) });
    expect(display.terminal.get('unit:a')).toBe('restart-required');
  });

  it('★ 待重启那一行是黄点（能用但有事要处理），不是绿点', () => {
    const display = deriveMarketDisplay({ snapshot: run({
        activity: [write('succeeded', 10)],
        restartRequired: [
          { requestId: 'r1', target: 'unit:a', kind: 'module', state: 'pending', since: 20, reason: 'applied' },
        ],
      }), facts: client(0), rows: [baseRowOf({ id: 'a', titleKey: 'a', state: 'installed', level: 'usable', canUninstall: true })] });

    expect(display.marketRows[0]).toMatchObject({ state: 'inactive' });
    expect(marketDotOf(display.marketRows[0] as never)).toBe('warning');
  });

  it('★ 已卸载/状态未知的行不再沿用旧的 green level', () => {
    const unknown = deriveMarketDisplay({ snapshot: run({ activity: [write('unconfirmed', 10)] }), facts: client(0), rows: [baseRowOf({ id: 'a', titleKey: 'a', state: 'installed', level: 'usable', canUninstall: true })] });
    expect(unknown.marketRows[0]).toMatchObject({ state: 'unknown' });
    expect('level' in (unknown.marketRows[0] as object)).toBe(false);
    expect(marketDotOf(unknown.marketRows[0] as never)).toBe('idle');
  });

  it('turns host restart into interrupted progress, not failed', () => {
    const display = deriveMarketDisplay({ snapshot: run({ activity: [write('interrupted', 10)] }), facts: client(0) });
    expect(display.progress.get('unit:a')?.phase).toBe('interrupted');
    expect(display.terminal.has('unit:a')).toBe(false);
  });

  it('does not let an old failed activity suppress a newer working one', () => {
    const display = deriveMarketDisplay({ snapshot: run({ activity: [write('failed', 30), write('working', 40, 'r2')] }), facts: client(0) });
    expect(display.progress.get('unit:a')?.requestId).toBe('r2');
    expect(display.terminal.has('unit:a')).toBe(false);
  });

  it('★ 依赖失败后点了更新/卸载：旧失败卡让位给新的那条，不再挂着', () => {
    const failedDep = {
      requestId: 'r1',
      target: 'shared:lib:opencli-workflow',
      origin: 'a',
      kind: 'installing-deps' as const,
      status: 'failed' as const,
      landing: 'roster' as const,
      startedAt: 10,
    };
    const working = write('working', 20, 'r2');

    const afterUpdate = deriveMarketDisplay({ snapshot: run({ activity: [failedDep, working] }), facts: client(0) });

    expect(afterUpdate.progress.get('unit:a')?.requestId).toBe('r2');
    expect(afterUpdate.failures).toHaveLength(0);
  });

  it('★ 更新又失败：卡换成新的那条，不叠两张', () => {
    const failedDep = {
      requestId: 'r1',
      target: 'shared:lib:opencli-workflow',
      origin: 'a',
      kind: 'installing-deps' as const,
      status: 'failed' as const,
      landing: 'roster' as const,
      startedAt: 10,
    };
    const failedUpdate = write('failed', 30, 'r2');

    const display = deriveMarketDisplay({ snapshot: run({ activity: [failedDep, failedUpdate] }), facts: client(0) });

    expect(display.failures).toHaveLength(1);
    expect(display.failures[0]?.requestId).toBe('r2');
  });

  it('★ 依赖失败后点更新、这次成功：卡彻底消失，不留在最新那条上', () => {
    const failedDep = {
      requestId: 'r1',
      target: 'shared:lib:opencli-workflow',
      origin: 'a',
      kind: 'installing-deps' as const,
      status: 'failed' as const,
      landing: 'roster' as const,
      startedAt: 10,
    };
    const succeeded = write('succeeded', 30, 'r2');

    const display = deriveMarketDisplay({ snapshot: run({ activity: [failedDep, succeeded] }), facts: client(0) });

    expect(display.failures).toHaveLength(0);
    expect(display.terminal.get('unit:a')).toBe('succeeded');
  });

  it('★ 依赖更新失败、但那依赖后来已经就绪 → 卡退场（结果对了就别再报错）', () => {
    const failedDep = {
      requestId: 'r1',
      target: 'shared:lib:opencli-workflow',
      origin: 'a',
      kind: 'updating-deps' as const,
      status: 'failed' as const,
      landing: 'roster' as const,
      startedAt: 10,
    };
    const capabilities = {
      a: {
        unit: 'a',
        status: 'ok' as const,
        needs: [{ id: 'lib:opencli-workflow', kind: 'lib' as const, name: 'opencli-workflow', status: 'ok' as const, detail: '' }],
      },
    };

    const display = deriveMarketDisplay({ snapshot: run({ activity: [failedDep], capabilities }), facts: client(0) });

    expect(display.failures).toHaveLength(0);
    expect(display.terminal.has('unit:a')).toBe(false);
  });

  it('★ 依赖就绪时行也不再挂「操作失败」：卡与副注一起退场', () => {
    const failedDep = {
      requestId: 'r1',
      target: 'shared:lib:opencli-workflow',
      origin: 'a',
      kind: 'updating-deps' as const,
      status: 'failed' as const,
      landing: 'roster' as const,
      startedAt: 10,
    };
    const capabilities = {
      a: {
        unit: 'a',
        status: 'ok' as const,
        needs: [{ id: 'lib:opencli-workflow', kind: 'lib' as const, name: 'opencli-workflow', status: 'ok' as const, detail: '' }],
      },
    };

    const display = deriveMarketDisplay({ snapshot: run({ activity: [failedDep], capabilities }), facts: client(0) });

    expect(display.failures).toHaveLength(0);
    expect(display.terminal.has('unit:a')).toBe(false);
  });

  it('★ 依赖仍是没就绪（不满足/没装）→ 卡留着', () => {
    const failedDep = {
      requestId: 'r1',
      target: 'shared:lib:opencli-workflow',
      origin: 'a',
      kind: 'updating-deps' as const,
      status: 'failed' as const,
      landing: 'roster' as const,
      startedAt: 10,
    };
    const capabilities = {
      a: {
        unit: 'a',
        status: 'missing' as const,
        needs: [
          { id: 'lib:opencli-workflow', kind: 'lib' as const, name: 'opencli-workflow', status: 'unsatisfied' as const, detail: '' },
        ],
      },
    };

    const display = deriveMarketDisplay({ snapshot: run({ activity: [failedDep], capabilities }), facts: client(0) });

    expect(display.failures).toHaveLength(1);
  });

  it('★ 能力数据还没回来 → 不猜，卡照旧留着', () => {
    const failedDep = {
      requestId: 'r1',
      target: 'shared:lib:opencli-workflow',
      origin: 'a',
      kind: 'updating-deps' as const,
      status: 'failed' as const,
      landing: 'roster' as const,
      startedAt: 10,
    };

    const display = deriveMarketDisplay({ snapshot: run({ activity: [failedDep] }), facts: client(0) });

    expect(display.failures).toHaveLength(1);
  });

  it('★ 装依赖进行中与失败都认在 installing-deps 上，失败后还能点「安装」重试', () => {
    const working = deriveMarketDisplay({ snapshot: run({ activity: [{ ...write('working', 10), kind: 'installing-deps' }] }), facts: client(0) });
    const failed = deriveMarketDisplay({ snapshot: run({ activity: [{ ...write('failed', 10), kind: 'installing-deps' }] }), facts: client(0) });

    expect(working.progress.get('unit:a')?.kind).toBe('installing-deps');
    expect(failed.failures[0]?.retry).toBe('install');
  });

  it('lets failed win over restart-required', () => {
    const display = deriveMarketDisplay({ snapshot: run({
        activity: [write('failed', 30)],
        restartRequired: [
          { requestId: 'r1', target: 'unit:a', kind: 'module', state: 'pending', since: 40, reason: 'applied' },
        ],
      }), facts: client(0) });
    expect(display.terminal.get('unit:a')).toBe('failed');
  });

  it('moves a pending restart marker to confirming on host restart', () => {
    const display = deriveMarketDisplay({ snapshot: run({
        restartRequired: [
          { requestId: 'r1', target: 'unit:a', kind: 'module', state: 'confirming', since: 30, reason: 'interrupted' },
        ],
      }), facts: client(0) });
    expect(display.progress.get('unit:a')?.phase).toBe('confirming');
    expect(display.terminal.has('unit:a')).toBe(false);
  });

  it('shows checking for a running target read and unknown for unchecked without old conclusion', () => {
    const display = deriveMarketDisplay({ snapshot: run({
        reads: [
          read({
            readId: 'read1',
            purpose: 'global',
            scope: { mode: 'targets', targets: ['unit:a'] },
            status: 'running',
            startedAt: 10,
          }),
        ],
      }), facts: client(0), rows: [rowOf('a', 'unknown')] });
    expect(display.progress.get('unit:a')?.kind).toBe('checking');
    expect(display.terminal.has('unit:a')).toBe(false);
  });

  it('★ 点「检查全部更新」时，已有结论的行不逐行闪「正在检测」（进度在页头）', () => {
    const display = deriveMarketDisplay({ snapshot: run({
        reads: [
          read({
            readId: 'read1',
            purpose: 'global',
            scope: { mode: 'all' },
            status: 'running',
            startedAt: 10,
          }),
        ],
      }), facts: client(0, new Set(['unit:a'])), rows: [rowOf('a', 'installed')] });
    expect(display.progress.has('unit:a')).toBe(false);
  });

  it('★ 动作落地后的确认读（verification）：有结论的行不闪回「正在检测」', () => {
    const display = deriveMarketDisplay({ snapshot: run({
        reads: [
          read({
            readId: 'read1',
            purpose: 'verification',
            scope: { mode: 'all' },
            status: 'running',
            startedAt: 10,
          }),
        ],
      }), facts: client(0, new Set(['unit:a'])), rows: [rowOf('a', 'installed')] });
    expect(display.progress.has('unit:a')).toBe(false);
  });

  it('keeps a trusted old conclusion on unchecked', () => {
    const facts = { ...client(0), lastConclusions: new Set(['unit:a']) };
    const display = deriveMarketDisplay({ snapshot: run({
        reads: [
          read({
            readId: 'read1',
            purpose: 'global',
            scope: { mode: 'targets', targets: ['unit:a'] },
            status: 'completed',
            outcome: 'unchecked',
            startedAt: 10,
            concludedAt: 20,
          }),
        ],
      }), facts: facts });
    expect(display.terminal.has('unit:a')).toBe(false);
  });

  it('closes an interrupted activity only through a bound verification read', () => {
    const display = deriveMarketDisplay({ snapshot: run({
        activity: [write('interrupted', 10)],
        reads: [
          read({
            readId: 'read1',
            purpose: 'verification',
            scope: { mode: 'targets', targets: ['unit:a'] },
            status: 'completed',
            outcome: 'confirmed',
            startedAt: 20,
            concludedAt: 30,
          }),
        ],
      }), facts: client(0) });
    expect(display.progress.has('unit:a')).toBe(false);
    expect(display.terminal.get('unit:a')).toBe('succeeded');
  });

  it('treats verification not-installed as failed for install, removed for removal', () => {
    const verification = read({
      readId: 'read1',
      purpose: 'verification',
      scope: { mode: 'targets', targets: ['unit:a'] },
      status: 'completed',
      outcome: 'not-installed',
      startedAt: 20,
      concludedAt: 30,
    });
    expect(
      deriveMarketDisplay({ snapshot: run({ activity: [write('interrupted', 10)], reads: [verification] }), facts: client(0) }).terminal.get(
        'unit:a',
      ),
    ).toBe('failed');
    expect(
      deriveMarketDisplay({ snapshot: run({ activity: [write('interrupted', 10, 'r1', 'removing')], reads: [verification] }), facts: client(0) }).terminal.get('unit:a'),
    ).toBe('removed');
  });

  it('expands a scope=all read to the current row targets', () => {
    const display = deriveMarketDisplay({ snapshot: run({
        reads: [
          read({ readId: 'read1', purpose: 'global', scope: { mode: 'all' }, status: 'running', startedAt: 10 }),
        ],
      }), facts: client(0, new Set(['unit:a'])), rows: [rowOf('a', 'unknown')] });
    expect(display.progress.get('unit:a')?.kind).toBe('checking');
  });

  it('keeps an unchecked read as "no conclusion" instead of stamping unknown', () => {
    const display = deriveMarketDisplay({ snapshot: run({
        reads: [
          read({
            readId: 'read1',
            purpose: 'global',
            scope: { mode: 'all' },
            status: 'completed',
            outcome: 'unchecked',
            startedAt: 10,
            concludedAt: 20,
          }),
        ],
      }), facts: client(0, new Set(['unit:a'])) });
    expect(display.terminal.get('unit:a')).toBeUndefined();
  });

  it('maps a scope=all failed read to probe-timeout', () => {
    const display = deriveMarketDisplay({ snapshot: run({
        reads: [
          read({ readId: 'read1', purpose: 'global', scope: { mode: 'all' }, status: 'failed', reason: 'timeout', startedAt: 10 }),
        ],
      }), facts: client(0, new Set(['unit:a'])) });
    expect(display.terminal.get('unit:a')).toBe('probe-timeout');
  });

  it('overlays progress onto a real MarketRow without moving it out of its section', () => {
    const row = baseRowOf({
      id: 'a',
      titleKey: 'unit.a',
      state: 'unchecked',
    });
    const display = deriveMarketDisplay({ snapshot: run({ activity: [write('working', 0)] }), facts: client(0), rows: [row] });
    expect(display.marketRows).toEqual([row]);
    expect(display.inProgress).toEqual([row]);
    expect(display.sections.some((section) => section.id === 'in-progress')).toBe(false);
    expect(display.sections.find((section) => section.id === 'not-installed')?.rows).toEqual([row]);
  });

  it('feeds a real MarketBody consumer from displayOfPending', () => {
    const row = baseRowOf({
      id: 'a',
      titleKey: 'unit.a',
      state: 'unchecked',
    });
    const pending = { id: 'a', action: 'install', since: 0 } as const;
    const working = displayOfPending([row], pending, false);
    expect(working.marketRows).toEqual([row]);
    expect(working.inProgress).toEqual([row]);
    expect(working.sections.some((section) => section.id === 'in-progress')).toBe(false);
    expect(working.sections.find((section) => section.id === 'not-installed')?.rows).toEqual([row]);

    const done = displayOfPending([row], pending, true);
    expect(done.inProgress).toEqual([]);
    expect(done.sections.find((section) => section.id === 'not-installed')?.rows).toEqual([row]);
  });

  it('turns a real landing read failure into failed', () => {
    const display = deriveMarketDisplay({ snapshot: run({
        activity: [write('awaiting-landing', 10)],
        reads: [
          read({
            readId: 'read1',
            purpose: 'landing',
            scope: { mode: 'targets', targets: ['unit:a'] },
            status: 'failed',
            reason: 'timeout',
            requestId: 'r1',
            startedAt: 20,
            concludedAt: 30,
          }),
        ],
      }), facts: client(0) });
    expect(display.terminal.get('unit:a')).toBe('failed');
  });

  it('keeps a succeeded target in checking until capability lands', () => {
    const row = baseRowOf({
      id: 'a',
      titleKey: 'a',
      state: 'unknown',
    });
    const display = deriveMarketDisplay({ snapshot: run({ activity: [write('succeeded', 0)] }), facts: client(0), rows: [row] });
    expect(display.marketRows[0]?.state).toBe('checking');
    expect(display.marketRows[0]?.stateToken).toBe('checking');
  });

  it('★ 自更新已经落地（待重启 / 已确认）→ 那条「正在更新…」当场收掉，别和「重启后生效」并排挂着', () => {
    const row = baseRowOf({
      id: 'workbench:self',
      titleKey: 'a',
      kind: 'workbench',
      state: 'pending-restart',
    });
    const activity: readonly ActivityEntry[] = [
      {
        requestId: 'r-wb',
        target: 'workbench:self',
        kind: 'updating',
        status: 'awaiting-landing',
        landing: 'workbench',
        startedAt: 10,
      },
    ];

    for (const state of ['pending-restart', 'ok'] as const) {
      const landed = deriveMarketDisplay({ snapshot: run({ activity, selfUpdate: { state, at: '2026-12-08T06:00:00.000Z' } }), facts: client(0), rows: [row] });
      expect(landed.progress.has('workbench:self'), state).toBe(false);
    }

    const running = deriveMarketDisplay({ snapshot: run({ activity, selfUpdate: { state: 'running', at: '2026-12-08T06:00:00.000Z' } }), facts: client(0), rows: [row] });
    expect(running.progress.get('workbench:self')?.phase).toBe('awaiting-landing');

    const migrating = deriveMarketDisplay({ snapshot: run({
        activity: [{ ...activity[0], requestId: 'r-mig', kind: 'migrating' }],
        selfUpdate: { state: 'pending-restart', at: '2026-12-08T06:00:00.000Z' },
      }), facts: client(0), rows: [row] });
    expect(migrating.progress.get('workbench:self')?.requestId).toBe('r-mig');
  });

  it('★ 工作台待重启要在侧栏徽标上说「重启后生效」', () => {
    const row = baseRowOf({
      id: 'workbench:self',
      titleKey: 'a',
      kind: 'workbench',
      state: 'pending-restart',
    });
    const display = deriveMarketDisplay({ snapshot: run({}), facts: client(0), rows: [row] });
    expect(display.badge?.labelKey).toBe('panels.market.pendingRestart');
  });

  it('does not turn a row in progress into the unknown badge', () => {
    const row = baseRowOf({
      id: 'a',
      titleKey: 'a',
      state: 'unknown',
    });
    const display = deriveMarketDisplay({ snapshot: run({ activity: [write('working', 0)] }), facts: client(0), rows: [row] });
    expect(display.progress.size).toBe(1);
    expect(display.badge).toBeNull();
  });

  it('★ 行内动作带真实步骤', () => {
    const display = deriveMarketDisplay({ snapshot: run({
        activity: [
          { ...write('working', 10), progress: { kind: 'steps', done: 2, total: 6, stage: 'execute', at: 11 } },
          { ...write('awaiting-landing', 20, 'r2'), target: 'unit:b' },
        ],
      }), facts: client(0), rows: [rowOf('a', 'installed'), rowOf('b', 'installed')] });

    expect(display.progress.get('unit:a')?.step).toMatchObject({ done: 2, total: 6, stage: 'execute' });
    expect(display.progress.get('unit:b')?.phase).toBe('awaiting-landing');
  });

  it('★ 检查读聚成模块/插件/合计三段进度', () => {
    const display = deriveMarketDisplay({ snapshot: run({
        reads: [
          {
            readId: 'r-mod',
            purpose: 'check',
            scope: { mode: 'all' },
            status: 'running',
            startedAt: 10,
            progress: { kind: 'targets', done: 3, total: 7, stage: 'check', part: 'modules', at: 11 },
          },
          {
            readId: 'r-plugin',
            purpose: 'check',
            scope: { mode: 'all' },
            status: 'running',
            startedAt: 12,
            progress: { kind: 'targets', done: 1, total: 2, stage: 'check', part: 'plugins', at: 13 },
          },
        ],
      }), facts: client(0) });

    expect(display.checkProgress.modules).toMatchObject({ done: 3, total: 7 });
    expect(display.checkProgress.plugins).toMatchObject({ done: 1, total: 2 });
    expect(display.checkProgress.all).toMatchObject({ done: 4, total: 9 });
  });
});

describe('spec 上的安装挂回模块行', () => {
  const PKG = '@p/module-argocd';
  const SPEC = `spec:git+ssh://git@host/market.git#abc&path:/artifacts/${PKG}`;
  const row = (extra: Partial<Parameters<typeof baseRowOf>[0]> = {}): MarketRow =>
    baseRowOf({
      id: 'argocd',
      titleKey: 'argocd',
      state: 'installed',
      canUpdate: true,
      canUninstall: true,
      pkg: PKG,
      ...extra,
    });
  const removal = (startedAt: number): ActivityEntry => ({
    requestId: 'r-remove',
    target: 'unit:argocd',
    kind: 'removing',
    status: 'succeeded',
    landing: 'removal',
    startedAt,
    result: 'removed',
  });

  it('★ 卸载之后又按 spec 装回来：旧的「已卸载」不再压着这一行', () => {
    const display = deriveMarketDisplay({ snapshot: run({
        activity: [
          removal(10),
          {
            requestId: 'r-install',
            target: SPEC,
            kind: 'installing',
            status: 'succeeded',
            landing: 'roster',
            startedAt: 20,
            result: 'installed',
          },
        ],
      }), facts: client(0), rows: [row()] });

    expect(display.terminal.get('unit:argocd')).toBe('succeeded');
    expect(display.marketRows[0]?.state).toBe('installed');
  });

  it('★ 卸载比那次安装更晚：还是「已卸载」', () => {
    const display = deriveMarketDisplay({ snapshot: run({
        activity: [
          {
            requestId: 'r-install',
            target: SPEC,
            kind: 'installing',
            status: 'succeeded',
            landing: 'roster',
            startedAt: 10,
            result: 'installed',
          },
          removal(20),
        ],
      }), facts: client(0), rows: [row()] });

    expect(display.terminal.get('unit:argocd')).toBe('removed');
    expect(display.marketRows[0]?.state).toBe('missing');
    expect(display.marketRows[0]?.stateToken).toBe('removed');
  });

  it('★ 卸载成功但旧版本还在行上：带已装版本的行直接消失，不闪「已卸载」', () => {
    const display = deriveMarketDisplay({ snapshot: run({ activity: [removal(20)] }), facts: client(0), rows: [row({ version: { installed: '1.2.2' } })] });

    expect(display.marketRows).toEqual([]);
  });

  it('★ 重装还在跑：先别报「已卸载」，跟着进度走', () => {
    const display = deriveMarketDisplay({ snapshot: run({
        activity: [
          removal(10),
          {
            requestId: 'r-install',
            target: SPEC,
            kind: 'installing',
            status: 'working',
            landing: 'roster',
            startedAt: 20,
          },
        ],
      }), facts: client(0), rows: [row()] });

    expect(display.terminal.has('unit:argocd')).toBe(false);
    expect(display.progress.has('unit:argocd')).toBe(true);
  });
});
