import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { PanelUnitReport } from '@dsh-workbench/shared/host-internal/unit';

import { ageText, healthOf, readText, renderList, renderPanel, renderStatus, statusOf } from '../model/diy/diy-report';
import { createUnitHealth } from '@/kernel/host/unit-health';

const temps: string[] = [];

afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function builtDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'wb-report-'));
  temps.push(dir);
  mkdirSync(join(dir, 'dist'), { recursive: true });
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ exports: { '.': './dist/host.js' } }), 'utf8');
  const host = join(dir, 'dist', 'host.js');
  writeFileSync(host, 'x', 'utf8');
  const past = new Date(Date.now() - 30_000);
  utimesSync(host, past, past);
  return dir;
}

function health(options: {
  mounted?: readonly string[];
  refused?: readonly { unit: string; reasons: readonly string[] }[];
  failures?: Readonly<Record<string, string>>;
}) {
  return createUnitHealth({
    failureOf: (unit) => options.failures?.[unit],
    units: {
      all: () => (options.mounted ?? []).map((unit) => ({ unit })),
      refusals: () => options.refused ?? [],
    },
  });
}

describe('healthOf（起得来没：装配失败的现场）', () => {
  it('挂上了 = ok', () => {
    expect(healthOf({ health: health({ mounted: ['demo'] }), unit: 'demo', installed: true })).toEqual({
      state: 'ok',
    });
  });

  it('装配期抛过 = failed + 原因（优先于"挂上了没有"）', () => {
    expect(
      healthOf({ health: health({ mounted: ['demo'], failures: { demo: 'routes 少了 overview' } }), unit: 'demo', installed: true }),
    ).toEqual({ state: 'failed', reason: 'routes 少了 overview' });
  });

  it('声明被拒 = failed + 拒因（不是"还没重启"）', () => {
    expect(
      healthOf({ health: health({ refused: [{ unit: 'demo', reasons: ['apiVersion 是 99', 'unit 撞了'] }] }), unit: 'demo', installed: true }),
    ).toEqual({ state: 'failed', reason: 'apiVersion 是 99；unit 撞了' });
  });

  it('★ 同一个 unit 被拒多次：报最新那一条（与其它读面一致）', () => {
    expect(
      healthOf({
        health: health({
          refused: [
            { unit: 'demo', reasons: ['旧理由'] },
            { unit: 'demo', reasons: ['新理由'] },
          ],
        }),
        unit: 'demo',
        installed: true,
      }),
    ).toEqual({ state: 'failed', reason: '新理由' });
  });

  it('装了但没挂上、也没有拒因 = absent（说清"还没读到声明"）', () => {
    const outcome = healthOf({ health: health({}), unit: 'demo', installed: true });
    expect(outcome.state).toBe('absent');
    expect(outcome.reason).toContain('重启');
  });

  it('没装 = absent"还没装"（不假装它在跑）', () => {
    expect(healthOf({ health: health({}), unit: 'demo', installed: false })).toEqual({
      state: 'absent',
      reason: '尚未安装',
    });
  });

  it('这台机器没给注册表：不报 ok，也不炸', () => {
    expect(healthOf({ health: undefined, unit: 'demo', installed: true }).state).toBe('absent');
  });
});

describe('时间与人话', () => {
  const now = 1_700_000_000_000;

  it('新鲜度分档（刚刚 / 秒 / 分钟 / 小时）', () => {
    expect(ageText(now - 1_000, now)).toBe('刚刚');
    expect(ageText(now - 30_000, now)).toBe('30 秒前');
    expect(ageText(now - 120_000, now)).toBe('2 分钟前');
    expect(ageText(now - 7_200_000, now)).toBe('2 小时前');
  });

  it('每种取数收尾都有一句人话（读不到时把码与原文都带上）', () => {
    expect(readText({ unit: 'demo', route: 'demo/o', phase: 'ready', at: now }, now)).toContain('已读取');
    expect(readText({ unit: 'demo', route: 'demo/o', phase: 'error', at: now }, now)).toContain('读取失败（unknown）');
    expect(
      readText(
        { unit: 'demo', route: 'demo/o', phase: 'error', at: now, error: { code: 'host-500', message: '宿主炸了' } },
        now,
      ),
    ).toContain('读取失败（host-500）：宿主炸了');
  });
});

describe('statusOf / renderStatus', () => {
  it('failed 时下一步是修它，不是重装（哪怕产物齐、也上了板）', () => {
    const status = statusOf({
      dir: '/tmp/nowhere',
      unit: 'demo',
      name: 'demo',
      installed: true,
      known: true,
      open: true,
      health: { state: 'failed', reason: 'boom' },
    });

    expect(status.next).toContain('它启动失败');
    expect(status.next).toContain('不要重新安装');
    expect(renderStatus('/w', [status])).toContain('启动：失败（boom）');
  });

  it('空的清单回到 list 那一屏（不打印"工作区："加一片空白）', () => {
    expect(renderStatus('/w', [])).toContain('没有模块源码');
  });

  it('这次构建没有生效：下一步说清原因与重启，不糊成"均已生效"', () => {
    const status = statusOf({
      dir: builtDir(),
      unit: 'demo',
      name: 'demo',
      installed: true,
      known: true,
      open: true,
      health: { state: 'ok' },
      applied: { at: 1_700_000_000_000, state: 'pending', reason: 'host-module' },
    });

    expect(status.next).toContain('没有生效');
    expect(status.next).toContain('不是可替换的插件');
    expect(status.next).toContain('重启');
    expect(status.next).not.toContain('均已生效');
    expect(renderStatus('/w', [status])).toContain('最近一次推送：未生效');
  });

  it('这台 dsh 未启用热更新：说清修改后要重启', () => {
    const status = statusOf({
      dir: builtDir(),
      unit: 'demo',
      name: 'demo',
      installed: true,
      known: true,
      open: true,
      health: { state: 'ok' },
      applied: { at: 1_700_000_000_000, state: 'unavailable', reason: '这台 dsh 未启用热更新' },
    });

    expect(status.next).toContain('无法热换模块');
    expect(status.next).toContain('重启');
  });

  it('换进去了：说已生效，并把回执打出来', () => {
    const status = statusOf({
      dir: builtDir(),
      unit: 'demo',
      name: 'demo',
      installed: true,
      known: true,
      open: true,
      health: { state: 'ok' },
      applied: { at: 1_700_000_000_000, state: 'applied' },
    });

    expect(status.next).toContain('均已生效');
    expect(renderStatus('/w', [status])).toContain('最近一次推送：已生效');
    expect(status.applied?.state).toBe('applied');
  });

  it('不在本工作区的模块：不拿 cwd 顶替产物，也不谎报"源码比产物新"', () => {
    const status = statusOf({
      dir: '',
      unit: 'demo',
      name: 'demo',
      installed: true,
      known: true,
      open: true,
      health: { state: 'ok' },
      applied: { at: 1_700_000_000_000, state: 'applied' },
    });

    expect(status.outside).toBe(true);
    expect(status.artifacts).toEqual([]);
    expect(status.stale).toBe(false);
    expect(status.next).toContain('不在当前工作区');

    const text = renderStatus('/w', [status]);
    expect(text).toContain('产物：不在本工作区，无法判定');
    expect(text).not.toContain('源码比产物新');
    expect(text).toContain('最近一次推送：已生效');
  });

  it('自动检查重新构建过：不误报「没收到推送」，也不归因到旧版 CLI', () => {
    const dir = builtDir();
    const at = Date.now();
    const status = statusOf({
      dir,
      unit: 'demo',
      name: 'demo',
      installed: true,
      known: true,
      open: true,
      health: { state: 'ok' },
      mountedAt: at - 60_000,
      applied: { at: at - 60_000, state: 'applied' },
      gateAt: at,
    });

    expect(status.next).toContain('自动检查时重新构建');
    expect(status.next).not.toContain('旧版');
    expect(status.next).not.toContain('没有收到');
  });

  it('没有自动检查记录的更新产物：说清去哪儿看推送，不猜 CLI 版本', () => {
    const dir = builtDir();
    const at = Date.now();
    const status = statusOf({
      dir,
      unit: 'demo',
      name: 'demo',
      installed: true,
      known: true,
      open: true,
      health: { state: 'ok' },
      mountedAt: at - 60_000,
      applied: { at: at - 60_000, state: 'applied' },
    });

    expect(status.next).toContain('没收到这次构建的推送');
    expect(status.next).toContain('构建输出最后一行');
    expect(status.next).not.toContain('旧版');
  });

  it('构建已经热换过（apply 记在产物之后）：不说没收到推送', () => {
    const dir = builtDir();
    const at = Date.now();
    const status = statusOf({
      dir,
      unit: 'demo',
      name: 'demo',
      installed: true,
      known: true,
      open: true,
      health: { state: 'ok' },
      mountedAt: at - 120_000,
      applied: { at: at + 60_000, state: 'applied' },
    });

    expect(status.next).not.toContain('没收到这次构建的推送');
    expect(status.next).toContain('均已生效');
  });

  it('发布时重新构建过：说清那一趟只发布、不热换', () => {
    const dir = builtDir();
    const at = Date.now();
    const status = statusOf({
      dir,
      unit: 'demo',
      name: 'demo',
      installed: true,
      known: true,
      open: true,
      health: { state: 'ok' },
      mountedAt: at - 60_000,
      applied: { at: at - 60_000, state: 'applied' },
      releaseAt: at,
    });

    expect(status.next).toContain('发布时重新构建');
    expect(status.next).toContain('workbench_diy_build');
    expect(status.next).not.toContain('没有收到');
  });
});

describe('renderPanel（面板上现在究竟是什么样）', () => {
  const now = 1_700_000_000_000;
  const report = (unit: string): PanelUnitReport => ({
    unit,
    at: now - 5_000,
    okAt: now - 5_000,
    cards: [{ unit, route: `${unit}/overview`, phase: 'ready', at: now - 5_000 }],
  });

  it('没有任何上报：说清两种可能，并且把没上报的卡也列出来', () => {
    const text = renderPanel({
      root: '/proj',
      rows: [{ unit: 'demo', name: 'demo', health: { state: 'ok' } }],
      board: ['demo'],
      at: 0,
      now,
    });

    expect(text).toContain('还没有面板运行态上报');
    expect(text).toContain('未上报');
  });

  it('有上报：每行带状态、取数收尾与崩溃次数', () => {
    const text = renderPanel({
      root: '/proj',
      rows: [
        { unit: 'demo', name: 'demo', health: { state: 'ok' }, report: report('demo') },
        {
          unit: 'bad',
          name: 'bad',
          health: { state: 'failed', reason: 'mount 抛了' },
          report: { ...report('bad'), crash: { unit: 'bad', reason: 'boom', at: now - 1_000, count: 3 } },
        },
      ],
      board: ['demo', 'bad'],
      at: now - 5_000,
      now,
    });

    expect(text).toContain('面板上有 2 个模块界面');
    expect(text).toContain('demo/overview 已读取');
    expect(text).toContain('未发生崩溃');
    expect(text).toContain('失败（mount 抛了）');
    expect(text).toContain('共 3 次');
  });
});

describe('renderList', () => {
  it('都装过时明说不要再装（这一跳一辈子只走一次）', () => {
    const text = renderList('/w', [
      { unit: 'demo', name: 'demo', description: '', installed: true, dir: '/w/demo' },
    ]);
    expect(text).toContain('均已安装过');
    expect(text).toContain('demo · 已安装');
  });

  it('还有没装的：给出 install 的调用形状', () => {
    const text = renderList('/w', [
      { unit: 'demo', name: 'demo', description: '一句话', installed: false, dir: '/w/demo' },
    ]);
    expect(text).toContain('workbench_diy_install');
    expect(text).toContain('一句话');
  });
});
