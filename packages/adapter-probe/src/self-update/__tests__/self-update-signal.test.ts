import { describe, expect, it } from 'vitest';
import type { UpdateJournalRecovery } from '@dsh-workbench/shared/host-internal/supply';
import type { SelfUpdateSteps } from '../self-update-steps.js';
import { signalRecoveryOf, type SignalRecoveryMarker } from '../self-update-signal.js';

const PLAN = { markerPath: '/tmp/self-update.json', rescue: '重跑更新命令', version: '2.0.0' } as unknown as SelfUpdateSteps;

function run(recovered: UpdateJournalRecovery, writeThrows = false) {
  const lines: string[] = [];
  const markers: SignalRecoveryMarker[] = [];
  signalRecoveryOf(PLAN, 'SIGTERM', {
    recoverJournal: () => recovered,
    writeMarker: (_plan, marker) => {
      if (writeThrows) throw new Error('磁盘满');
      markers.push(marker);
    },
    report: (line) => lines.push(line),
    now: () => '2026-12-31T00:00:00.000Z',
  });
  return { lines, markers };
}

describe('self-update-signal：信号收尾四分支', () => {
  it('none 只报一句，不写 marker', () => {
    const { lines, markers } = run({ kind: 'none' });
    expect(lines).toEqual(['收到 SIGTERM，没有换版日志要处理']);
    expect(markers).toEqual([]);
  });

  it('cleared 且 dirty 写 committed marker，版本取日志的 to', () => {
    const { lines, markers } = run({ kind: 'cleared', from: '1.0.0', to: '2.0.0', dirty: true });
    expect(lines).toEqual(['收到 SIGTERM，换版已经提交（日志下次再清）']);
    expect(markers).toEqual([{ kind: 'committed', version: '2.0.0', at: '2026-12-31T00:00:00.000Z' }]);
  });

  it('cleared 且干净同样补写 marker；写失败只报一句', () => {
    expect(run({ kind: 'cleared', from: '1.0.0', to: '2.0.0' }).markers).toHaveLength(1);
    const { lines, markers } = run({ kind: 'cleared', from: '1.0.0', to: '2.0.0' }, true);
    expect(markers).toEqual([]);
    expect(lines.at(-1)).toBe('状态文件没写成：Error: 磁盘满');
  });

  it('restored 报回到的版本', () => {
    const { lines, markers } = run({ kind: 'restored', from: '1.0.0', to: '2.0.0', detail: '已还原' });
    expect(lines).toEqual(['收到 SIGTERM，已经回到 1.0.0']);
    expect(markers).toEqual([]);
  });

  it('kept 报详情与救法', () => {
    const { lines, markers } = run({ kind: 'kept', from: '1.0.0', to: '2.0.0', detail: '目录占用' });
    expect(lines).toEqual(['收到 SIGTERM，现场没能自动恢复：目录占用', '救法：重跑更新命令']);
    expect(markers).toEqual([]);
  });
});
