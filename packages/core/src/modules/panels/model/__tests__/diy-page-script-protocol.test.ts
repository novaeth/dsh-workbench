import { describe, expect, it } from 'vitest';
import {
  LOGS_ARM_SCRIPT,
  LOGS_CAP,
  LOGS_KEY,
  LOGS_LEVELS,
  LOGS_READ_DESCRIPTION,
  LOGS_READ_SCRIPT,
  LOGS_SHOW,
  LOGS_STOP_DESCRIPTION,
  LOGS_STOP_SCRIPT,
  LOGS_TEXT_MAX,
  LOGS_WATCH_DESCRIPTION,
  PAGE_PROBE,
  logsArmReadOf,
  logsReadOf,
  logsStopReadOf,
  pageProbeReadOf,
  renderLogs,
} from '../diy/diy-page-script-protocol';

describe('DIY 页内脚本协议：脚本、返回壳、解码同住一处', () => {
  it('description 里的上限从协议常量派生', () => {
    expect(LOGS_WATCH_DESCRIPTION).toContain(`最多 ${String(LOGS_CAP)} 条`);
    expect(LOGS_WATCH_DESCRIPTION).toContain(`单条截 ${String(LOGS_TEXT_MAX)} 字`);
    expect(LOGS_READ_DESCRIPTION).toContain(`最近 ${String(LOGS_SHOW)} 条`);
    expect(LOGS_STOP_DESCRIPTION).toContain('停止控制台监听');
  });

  it('日志三脚本与页面自检脚本都引用同一份键与上限', () => {
    expect(LOGS_ARM_SCRIPT).toContain(`const CAP = ${String(LOGS_CAP)}`);
    expect(LOGS_ARM_SCRIPT).toContain(JSON.stringify(LOGS_LEVELS));
    expect(LOGS_READ_SCRIPT).toContain(LOGS_KEY);
    expect(LOGS_STOP_SCRIPT).toContain(JSON.stringify(LOGS_LEVELS));
    expect(PAGE_PROBE).toContain('shown: drawn');
  });

  it('装钩子脚本回执 → 解码往返，缺字段回落默认值', () => {
    const payload = JSON.parse(
      JSON.stringify({ ok: true, cap: LOGS_CAP, levels: LOGS_LEVELS.length, hooked: 5, size: 0 }),
    ) as Record<string, unknown>;
    expect(logsArmReadOf(payload)).toEqual({
      ok: true,
      cap: LOGS_CAP,
      levels: LOGS_LEVELS.length,
      hooked: 5,
      size: 0,
    });
    expect(logsArmReadOf(undefined)).toEqual({ ok: false, cap: LOGS_CAP, levels: 0, hooked: 0, size: 0 });
  });

  it('读日志脚本回执 → 解码往返，文案只列最近上限条', () => {
    const lines = Array.from({ length: LOGS_SHOW + 2 }, (_, index) => ({
      level: 'log',
      text: `第 ${String(index)} 条`,
      at: index,
    }));
    const payload = JSON.parse(JSON.stringify({ ok: true, seen: lines.length, lines })) as Record<string, unknown>;
    const read = logsReadOf(payload);
    expect(read.ok).toBe(true);
    expect(read.seen).toBe(LOGS_SHOW + 2);
    expect(read.lines).toHaveLength(LOGS_SHOW + 2);
    const text = renderLogs(read);
    expect(text).toContain(`共 ${String(LOGS_SHOW + 2)} 条`);
    expect(text).not.toContain('第 1 条\n');
  });

  it('卸钩子脚本回执 → 解码往返，缺回执不当成卸成功', () => {
    expect(logsStopReadOf({ ok: true, unhooked: 3, dropped: 9 })).toEqual({ ok: true, unhooked: 3, dropped: 9 });
    expect(logsStopReadOf(undefined)).toEqual({ ok: false, unhooked: null, dropped: 0 });
  });

  it('页面自检脚本回执 → 解码往返，脏值落安全默认', () => {
    const payload = JSON.parse(
      JSON.stringify({
        plugin: '@dsh-workbench/core',
        pid: 42,
        url: 'http://127.0.0.1:3081/',
        title: '工坊',
        where: 'workbench',
        board: 'board-a',
        open: true,
        shown: true,
      }),
    ) as Record<string, unknown>;
    expect(pageProbeReadOf(payload)).toEqual({
      plugin: '@dsh-workbench/core',
      pid: 42,
      url: 'http://127.0.0.1:3081/',
      title: '工坊',
      where: 'workbench',
      board: 'board-a',
      open: true,
      shown: true,
    });
    expect(pageProbeReadOf(undefined)).toBeUndefined();
    expect(pageProbeReadOf({ plugin: 1, pid: 'x', open: 'yes', shown: 1 })).toEqual({
      plugin: '',
      pid: null,
      url: '',
      title: '',
      where: '',
      board: '',
      open: null,
      shown: false,
    });
  });
});
