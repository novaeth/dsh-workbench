import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { validateWorld } from '@dsh-workbench/testkit';
import { longTaskRowOf } from '@dsh-workbench/shared/contract/long-task/row';
import addModuleScenes from '../scenes/add-module.json';
import bootGateScenes from '../scenes/boot-gate.json';
import longTaskScenes from '../scenes/long-task.json';
import marketReadFailureScenes from '../scenes/market-read-failure.json';
import marketSlowScenes from '../scenes/market-slow.json';
import marketMatrixScenes from '../scenes/market-matrix.json';
import marketWorkbenchScenes from '../scenes/market-workbench.json';
import marketScenes from '../scenes/market.json';
import transportScenes from '../scenes/transport.json';
import panelConfigScenes from '../scenes/panel-config.json';
import panelScenes from '../scenes/panel.json';
import stateFaultScenes from '../scenes/state-faults.json';
import marketIntermediateScenes from '../scenes/market-intermediate.json';
import marketProgressScenes from '../scenes/market-progress.json';
import { MARKET_AUDIT_SCENES } from '../market-audit';
import { SCENES } from '../scenes';

describe('夹具场景', () => {
  it('★ 场景文件的分组和页面上的分组一一对应', () => {
    const files: readonly (readonly [string, readonly { readonly group?: string }[]])[] = [
      ['market-read-failure', marketReadFailureScenes],
      ['market-slow', marketSlowScenes],
      ['market-matrix', marketMatrixScenes],
      ['market-workbench', marketWorkbenchScenes],
      ['market', marketScenes],
      ['transport', transportScenes],
      ['panel', panelScenes],
      ['panel-config', panelConfigScenes],
      ['add-module', addModuleScenes],
      ['boot-gate', bootGateScenes],
      ['long-task', longTaskScenes],
      ['state-faults', stateFaultScenes],
      ['market-intermediate', marketIntermediateScenes],
      ['market-progress', marketProgressScenes],
      ['market-audit', MARKET_AUDIT_SCENES],
    ];
    const expected: Readonly<Record<string, string>> = {
      'market-read-failure': '市场读失败',
      'market-slow': '电脑卡 · 网络慢',
      'market-matrix': '市场状态矩阵',
      'market-workbench': '工作台',
      market: '模块市场',
      transport: '模块市场',
      panel: '面板',
      'panel-config': '面板配置',
      'add-module': '添加模块',
      'boot-gate': '启动页',
      'long-task': '长任务',
      'state-faults': '中间态复现',
      'market-intermediate': '市场中间态复现',
      'market-progress': '市场进度截图',
      'market-audit': '审计复现',
    };
    let total = 0;
    for (const [name, scenes] of files) {
      expect(scenes.length, name).toBeGreaterThan(0);
      total += scenes.length;
      for (const scene of scenes) expect(scene.group, name).toBe(expected[name]);
    }
    expect(total).toBe(SCENES.length - 1);
  });

  it('★ 每个场景都是合法世界（不变量 + provenance）', () => {
    expect(SCENES.length).toBeGreaterThan(0);
    for (const scene of SCENES) {
      expect(validateWorld(scene.world)).toEqual({ ok: true });
      expect(scene.world.provenance.kind).not.toBe('');
    }
  });

  it('★ 面板场景各自落在看板或面板配置，不混成一组', () => {
    const panel = SCENES.filter((scene) => scene.id.startsWith('panel-'));
    expect(panel.length).toBeGreaterThan(0);
    for (const scene of panel) {
      expect(scene.group === '面板' || scene.group === '面板配置' || scene.group === '市场状态矩阵').toBe(true);
    }
    const groupOf = (id: string): string | undefined => SCENES.find((scene) => scene.id === id)?.group;
    expect(groupOf('panel-manifests-failed')).toBe('市场状态矩阵');
    const board = panel
      .filter((scene) => scene.group === '面板' || scene.group === '市场状态矩阵')
      .map((scene) => scene.id);
    expect(board).toEqual(
      expect.arrayContaining([
        'panel-manifests-failed',
        'panel-manifests-reading',
        'panel-many-cards',
        'panel-card-crash',
        'panel-step',
      ]),
    );
  });

  it('★★ 长任务：阶段树、标题、目标唯一、stoppable 的口径一致', () => {
    const scenes = SCENES.filter((scene) => scene.group === '长任务');
    expect(scenes.length).toBeGreaterThan(0);
    for (const scene of SCENES) {
      const seen = new Set<string>();
      for (const row of scene.world.longTasks ?? []) {
        expect(row.snapshot.stages.length, scene.id + ': ' + row.id).toBeGreaterThan(0);
        const key = [row.unit, row.workspace, row.target].join('|');
        expect(seen.has(key), scene.id + ': ' + key).toBe(false);
        seen.add(key);
        const current = longTaskRowOf(row.unit, row.snapshot, row.stoppable).current;
        if (current !== undefined) {
          const headline = row.snapshot.headline ?? row.target;
          expect(headline.includes(current), scene.id + ': ' + current).toBe(false);
        }
        const live = row.status === 'running' || row.status === 'stopping' || row.status === 'needs-human';
        if (live) expect(row.stoppable, scene.id + '/' + row.id).toBe(true);
      }
    }
  });

  it('★ 样本 face 的文案键必须带 unit 前缀（否则整份词表被跳过，卡片标题变成裸键）', () => {
    const source = readFileSync(new URL('../../../client.js', import.meta.url), 'utf8');

    expect(source).toContain("[id + '.title', title]");
    expect(source).not.toContain("'dsh-workbench.unit.'");
  });

  it('★ 场景组顺序由数据决定：新增 JSON 分类不用再改客户端', () => {
    const source = readFileSync(new URL('../../../client.js', import.meta.url), 'utf8');

    expect(source).not.toContain("var order = ['市场状态矩阵'");
    expect(source).toContain('var name = groupOfScene(scene);');
    expect(source).toContain('names.map(function (name) { return [name, buckets[name]]; })');
  });

  it('★★ 审计复现：报告里的每条场景都能由用户点出来，且有完整时间线（不是静态态）', () => {
    const coverage: readonly (readonly [string, string])[] = [
      ['P0-1 卸载后 pending 永不落地', 'audit-uninstall-lock'],
      ['P0-2 更新依赖 target 双前缀', 'audit-dependency-lock'],
      ['P0-3 返回式失败被记成功', 'audit-failed-success'],
      ['P0-3 取消后仍显示已安装', 'audit-cancel-install'],
      ['P0-4 待重启记在 spec 上', 'audit-restart-spec'],
      ['P1 落地读 5 秒超时直接判失败', 'audit-landing-timeout'],
      ['P1 未确认只剩状态未知', 'audit-unconfirmed'],
      ['P1 working 没有超时兜底', 'audit-working-forever'],
      ['P1 1.5 秒轮询 abort 在飞快照', 'audit-poll-abort'],
      ['P1 失败卡只认最新那一行', 'audit-two-failures'],
      ['P2 待重启的行仍给更新按钮', 'audit-restart-update'],
      ['P1 全部更新时部分失败被吞', 'audit-update-all'],
    ];
    const extras: readonly (readonly [string, string])[] = [
      ['构建待批准 · journaled 仍留本地批准卡', 'audit-build-approval'],
      ['批量全成功 · 只出一条汇总', 'audit-batch-all-ok'],
      ['bin 依赖进度按 origin 挂回模块行', 'audit-bin-origin'],
      ['重新安装的成功 toast 说「已重新安装」', 'audit-reinstall-toast'],
      ['自更新换版 · 进度与「重启后生效」不同时出现', 'audit-self-update-swap'],
      ['添加模块慢装 · 切走回来还能看任务与迟到提示', 'audit-slow-add-install'],
    ];
    const byId = new Map(SCENES.map((scene) => [scene.id, scene]));
    const missing: string[] = [];
    for (const [item, id] of coverage) {
      const scene = byId.get(id);
      if (scene === undefined) {
        missing.push(item + ': ' + id);
        continue;
      }
      expect(scene.group, item).toBe('审计复现');
      expect(scene.world.writes?.['provision'], item).toMatchObject({ kind: 'live' });
      expect(Object.keys(scene.flows ?? {}).length, item).toBeGreaterThan(0);
    }
    expect(missing).toEqual([]);
    for (const [item, id] of extras) {
      const scene = byId.get(id);
      expect(scene, item).toBeDefined();
      expect(scene?.group, item).toBe('审计复现');
    }
    expect(MARKET_AUDIT_SCENES).toHaveLength(coverage.length + extras.length);
    for (const scene of MARKET_AUDIT_SCENES) {
      const listed =
        coverage.some(([, id]) => id === scene.id) || extras.some(([, id]) => id === scene.id);
      expect(listed, scene.id + ' 不在审计清单里（要么进 coverage，要么进 extras）').toBe(true);
      for (const [action, flow] of Object.entries(scene.flows ?? {})) {
        expect(action, scene.id).not.toBe('');
        if (scene.id !== 'audit-working-forever') {
          expect(
            flow.phases.some((phase) => phase.respond !== undefined),
            scene.id + '/' + action + ' 没有回包：用户点完会永远挂着',
          ).toBe(true);
        }
      }
    }
    const uninstall = byId.get('audit-uninstall-lock')?.flows?.['remove-bundle'];
    expect(uninstall?.target, 'P0-1：修复后卸载按 unit 记，pending 才落得下来').toBe('unit:fixture-jenkins');
    expect(
      uninstall?.phases.some((phase) => phase.world?.kind === 'remove'),
      'P0-1：世界里的模块真的消失，并且不再留幽灵行',
    ).toBe(true);
    expect(
      uninstall?.phases.some((phase) => phase.status === 'succeeded'),
      'P0-1：卸载最终要落到 succeeded',
    ).toBe(true);
    const dependency = byId.get('audit-dependency-lock')?.flows?.['update-dependency'];
    expect(dependency?.target, 'P0-2：依赖 target 是 shared:lib:<name>，不再双前缀').toBe(
      'shared:lib:opencli-workflow',
    );
    expect(
      dependency?.phases.some((phase) => phase.world?.kind === 'needs'),
      'P0-2：依赖在世界上真的升到最新，落地读才过',
    ).toBe(true);
    const failed = byId.get('audit-failed-success')?.flows?.['update-bundle'];
    expect(failed?.phases.some((phase) => phase.respond?.application === 'failed'), 'P0-3：写回失败').toBe(true);
    expect(
      failed?.phases.some((phase) => phase.status === 'succeeded'),
      'P0-3：失败不能再被落地写成成功',
    ).toBe(false);
    const restart = byId.get('audit-restart-spec')?.flows?.['install-bundle'];
    expect(
      restart?.phases.some((phase) => phase.restart?.target === 'unit:fixture-hello'),
      'P0-4：待重启记在 unit 上，行与徽标才看得到',
    ).toBe(true);
    expect(
      restart?.phases.some((phase) => phase.respond?.application === 'restart-required'),
      '结果屏要说「重启后生效」，不能写成已生效',
    ).toBe(true);
    expect(
      byId.get('audit-restart-update')?.flows?.['update-bundle']?.phases.some(
        (phase) => phase.restart?.target === 'unit:{unit}',
      ),
      'P2：待重启只留一条更新按钮不再出现的时间线',
    ).toBe(true);
    expect(
      byId.get('audit-landing-timeout')?.flows?.['update-bundle']?.phases.some(
        (phase) => phase.status === 'failed',
      ),
      'P1：快照慢不再把成功写成 failed',
    ).toBe(false);
    expect(
      byId.get('audit-update-all')?.flows?.['update-plugin:@acme/notes']?.phases.some(
        (phase) => phase.respond?.application === 'failed',
      ),
      'P1：全部更新里的失败要能出现在汇总卡里',
    ).toBe(true);
    expect(byId.get('audit-poll-abort')?.world.faults['panels/market/snapshot']).toMatchObject({ kind: 'latency' });
    expect(
      byId.get('audit-failed-success')?.flows?.['update']?.target,
      '同一段流程也要挂在 update 上（有些行走的是 update）',
    ).toBe('unit:{unit}');
    expect(
      byId.get('audit-update-all')?.flows?.['update-plugin:@acme/search']?.target,
      '插件 target 用包名：行的 id 就是 plugin:<pkg>',
    ).toBe('plugin:@acme/search');
  });

  it('场景 id 唯一、标签非空', () => {
    const ids = new Set<string>();
    for (const scene of SCENES) {
      expect(ids.has(scene.id)).toBe(false);
      ids.add(scene.id);
      expect(scene.label).not.toBe('');
    }
  });
});
