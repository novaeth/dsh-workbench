import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { validateWorld } from '@dsh-workbench/testkit';
import { longTaskRowOf } from '@dsh-workbench/shared/contract/long-task/row';
import addModuleScenes from '../scenes/add-module.json';
import bootGateScenes from '../scenes/boot-gate.json';
import longTaskScenes from '../scenes/long-task.json';
import marketJournalScenes from '../scenes/market-journal.json';
import marketReadFailureScenes from '../scenes/market-read-failure.json';
import marketSlowScenes from '../scenes/market-slow.json';
import marketMatrixScenes from '../scenes/market-matrix.json';
import marketWorkbenchScenes from '../scenes/market-workbench.json';
import marketScenes from '../scenes/market.json';
import transportScenes from '../scenes/transport.json';
import panelConfigScenes from '../scenes/panel-config.json';
import panelScenes from '../scenes/panel.json';
import editionScenes from '../scenes/edition.json';
import stateFaultScenes from '../scenes/state-faults.json';
import marketIntermediateScenes from '../scenes/market-intermediate.json';
import marketProgressScenes from '../scenes/market-progress.json';
import { MARKET_AUDIT_SCENES } from '../market-audit';
import { SCENES } from '../scenes';

describe('夹具场景', () => {
  it('★ 场景文件的分组和页面上的分组一一对应', () => {
    const files: readonly (readonly [string, readonly { readonly group?: string }[]])[] = [
      ['market-journal', marketJournalScenes],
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
      ['edition', editionScenes],
      ['state-faults', stateFaultScenes],
      ['market-intermediate', marketIntermediateScenes],
      ['market-progress', marketProgressScenes],
      ['market-audit', MARKET_AUDIT_SCENES],
    ];
    const expected: Readonly<Record<string, string>> = {
      'market-journal': '市场进行中',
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
      edition: '官方与自定义',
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

  it('★ 矩阵里的状态带足数据：正在检测有模块、被挡带版本要求、已装版带 core peer', () => {
    const blocked = SCENES.find((scene) => scene.id === 'market-version-blocked');
    const module = blocked?.world.machine.modules[0];
    expect(module?.latestBlocked).toMatchObject({
      kind: 'needs-workbench',
      requirements: { 'engines.dsh': '1.6' },
    });

    const mismatch = SCENES.find((scene) => scene.id === 'market-installed-needs-workbench');
    expect(mismatch?.world.machine.modules[0]?.installedBlocked).toMatchObject({
      kind: 'needs-workbench',
      requirements: { '@dsh-workbench/core': '^1.6.0' },
      runtimeVersion: '1.5.6',
    });
    expect(mismatch?.world.machine.workbench.latest).toBe('1.6.0');

    const derived = marketMatrixScenes.find(
      (scene) => scene.id === 'market-derived-lib-outdated',
    ) as
      | {
          readonly modules: readonly { readonly manifest: { readonly needs?: readonly { kind: string; required?: boolean }[] } }[];
          readonly capabilities: readonly { status: string }[];
        }
      | undefined;
    const derivedLib = derived?.modules[0]?.manifest.needs?.find((need) => need.kind === 'lib');
    expect(derivedLib?.required, '派生 lib 现在是必需依赖，夹具别再标可选').not.toBe(false);
    expect(derived?.capabilities[0]?.status, '派生 lib 旧了 → 单元就是 outdated').toBe('outdated');

    const outdated = marketMatrixScenes.find(
      (scene) => scene.id === 'market-derived-lib-outdated',
    ) as { capabilities: readonly { needs: readonly { id: string; command?: string }[] }[] } | undefined;
    const lib = outdated?.capabilities[0]?.needs.find((need) => need.id === 'lib:opencli-workflow');
    expect(lib?.command, '旧的 lib 没带安装命令，详情会写「无法更新」').toBeTruthy();
  });

  it('★ 主矩阵每一行一个场景；清单读不出另有市场侧那一份', () => {
    const ids = new Set(SCENES.map((scene) => scene.id));
    const rows: readonly (readonly [string, string | readonly string[]])[] = [
      ['能用', 'market-ok'],
      ['能用 · 有新版', 'market-new-version'],
      ['能用 · 已装版要求更高工作台', 'market-installed-needs-workbench'],
      ['能用 · 依赖有新版本', 'market-deps-newer'],
      ['npm 装出来的命令 · 摊出一条可选依赖', 'market-derived-lib'],
      ['npm 装出来的命令 · 可选依赖旧了', 'market-derived-lib-outdated'],
      ['能用 · 可选依赖未装', 'market-optional-missing'],
      ['能用 · 依赖有新版本 × 可选依赖未装', 'market-optional-deps-newer'],
      ['能用 · 新版暂不可装', 'market-version-blocked'],
      ['缺命令（有可执行命令）', 'market-missing-command'],
      ['缺命令（无可执行命令）', 'market-missing-command-manual'],
      ['依赖未装（装过）', 'market-deps-missing'],
      ['无法启动（有包名）', 'market-mount-failed'],
      ['无法启动（无包名）', 'market-mount-failed-no-pkg'],
      ['未加载（有包名）', 'market-refused'],
      ['未加载（无包名）', 'market-refused-no-pkg'],
      ['运行时对不上', 'market-unsupported'],
      ['已卸载', 'market-released'],
      ['已卸载 · 包还在盘上', 'market-released-installed'],
      ['从未装', 'market-absent'],
      ['正在检测', 'market-probing'],
      ['重启后生效', 'market-restart-pending'],
      ['待迁移', 'market-migration'],
      ['重启会回退', 'market-disk-older'],
      ['版本不一致', 'market-drift'],
      ['清单读不出', ['panel-manifests-failed', 'market-unreadable']],
    ];
    const missing: string[] = [];
    for (const [name, sceneIds] of rows) {
      for (const id of typeof sceneIds === 'string' ? [sceneIds] : sceneIds) {
        if (!ids.has(id)) missing.push(`${name}: ${id}`);
      }
    }
    expect(rows).toHaveLength(26);
    expect(missing).toEqual([]);

    const matrix = SCENES.filter((scene) => scene.group === '市场状态矩阵');
    expect(matrix).toHaveLength(24);
    const keys = matrix.map((scene) => `${scene.label} | ${scene.note ?? ''}`);
    expect(new Set(keys).size).toBe(keys.length);

    const workbench = SCENES.filter((scene) => scene.group === '工作台').map((scene) => scene.id);
    expect(workbench.sort()).toEqual([
      'market-disk-older',
      'market-migration',
      'market-restart-pending',
      'workbench-broken',
      'workbench-reinstall-failed',
      'workbench-self-update-failed',
    ]);
  });

  it('★ 读不到工作台：连不上 / 超时 / 回了错误 / 记录损坏各一档', () => {
    const scenes = SCENES.filter((scene) => scene.group === '市场读失败');
    expect(scenes.map((scene) => scene.id).sort()).toEqual([
      'market-read-http',
      'market-read-journal',
      'market-read-offline',
      'market-read-timeout',
    ]);

    const faultOf = (id: string): unknown =>
      SCENES.find((scene) => scene.id === id)?.world.faults['panels/market/snapshot'];
    expect(faultOf('market-read-offline')).toMatchObject({ kind: 'text', status: 200 });
    expect(faultOf('market-read-timeout')).toMatchObject({
      kind: 'envelope',
      body: { ok: false, error: { code: 'timeout' } },
    });
    expect(faultOf('market-read-http')).toMatchObject({ kind: 'http', status: 503 });
    expect(faultOf('market-read-journal')).toBeUndefined();
    expect(SCENES.find((scene) => scene.id === 'market-read-journal')?.snapshot?.journalError).toEqual(
      expect.any(String),
    );
  });

  it('★ 电脑卡 · 网络慢：自更新 / 安装 / 更新 / 卸载 / 交叉都在，且没有失败结局', () => {
    const scenes = SCENES.filter((scene) => scene.group === '电脑卡 · 网络慢');
    expect(scenes.length).toBe(17);
    expect(scenes.map((scene) => scene.id)).toEqual(
      expect.arrayContaining([
        'slow-self-update-queued',
        'slow-self-update-running',
        'slow-self-update-pending-restart',
        'slow-install-working',
        'slow-update-working',
        'slow-uninstall-working',
        'slow-install-awaiting',
        'slow-update-pending-restart',
        'slow-uninstall-succeeded',
        'slow-cross-install-update',
        'slow-cross-update-uninstall',
        'slow-cross-self-update-install',
        'slow-cross-three',
        'slow-cross-confirming',
        'slow-cross-plugin',
        'slow-cross-success-mixed',
        'slow-live',
      ]),
    );
    expect(scenes.find((scene) => scene.id === 'slow-live')?.world.writes?.['provision']).toMatchObject({
      kind: 'live',
      ms: 20_000,
    });
    const activity = scenes.flatMap(
      (scene) =>
        (scene.snapshot as { readonly activity?: readonly { readonly status?: string }[] } | undefined)?.activity ?? [],
    );
    const statuses = activity.map((entry) => entry.status);
    expect(statuses).not.toContain('failed');
    expect(statuses).not.toContain('unconfirmed');
    expect(statuses).not.toContain('interrupted');
    expect(statuses).not.toContain('cancelled');
    const selfUpdateStates = scenes
      .map((scene) => (scene.world.machine.selfUpdate === undefined ? undefined : scene.world.machine.selfUpdate.state))
      .filter((state) => state !== undefined);
    expect(selfUpdateStates).toEqual(expect.arrayContaining(['queued', 'running', 'pending-restart']));
    expect(selfUpdateStates).not.toContain('failed');
    const slow = scenes.filter((scene) => {
      const snapshot = scene.snapshot as
        | { readonly serverNow?: number; readonly activity?: readonly { readonly startedAt?: number }[] }
        | undefined;
      return (snapshot?.activity ?? []).some((entry) => (snapshot?.serverNow ?? 0) - (entry.startedAt ?? 0) > 15_000);
    });
    expect(slow.length).toBeGreaterThan(0);
  });

  it('★ 可选依赖没装 + 必装依赖旧：场景把可选那条的 required:false 带上', () => {
    const scene = SCENES.find((one) => one.id === 'market-optional-deps-newer');
    const row = scene?.world.machine.capabilities.find((one) => one.unit === 'fixture-cmdb');

    expect(row?.status).toBe('outdated');
    expect(row?.needs?.find((need) => need.kind === 'env')?.required).toBe(false);
  });

  it('★ 看板的每一档都落在主矩阵场景上', () => {
    const matrix = SCENES.filter((scene) => scene.group === '市场状态矩阵').map((scene) => scene.id);

    expect(matrix).toContain('market-ok');
    expect(matrix).toContain('market-missing-command');
    expect(matrix).toContain('market-missing-command-manual');
    expect(matrix).toContain('market-refused');
    expect(matrix).toContain('market-absent');
    expect(matrix).toContain('market-mount-failed');
    expect(matrix).toContain('market-probing');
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

  it('★★ 长任务组穷举六态：running / stopping / needs-human / ok / failed / stopped 各有场景', () => {
    const scenes = SCENES.filter((scene) => scene.group === '长任务');
    expect(scenes).toHaveLength(19);
    const statuses = new Set(scenes.flatMap((scene) => (scene.world.longTasks ?? []).map((row) => row.status)));
    expect([...statuses].sort()).toEqual([
      'failed',
      'needs-human',
      'ok',
      'running',
      'stopped',
      'stopping',
    ]);
    const ids = scenes.map((scene) => scene.id);
    expect(ids).toContain('long-task-all');
    expect(ids).toContain('long-task-empty');
    expect(ids).toContain('long-task-unstoppable');
    expect(ids).toContain('long-task-stopping');
    expect(ids).toContain('long-task-detail-gone');
  });

  it('★★ 每条长任务都带阶段树：不许再出现「只有状态、没有树」的空壳（当前阶段与干预都从树推）', () => {
    for (const scene of SCENES) {
      for (const row of scene.world.longTasks ?? []) {
        expect(row.snapshot.stages.length, `${scene.id}: ${row.id}`).toBeGreaterThan(0);
      }
    }
  });

  it('★★ 当前阶段不能跟标题重复：撞了行上就不画（夹具别把阶段名起进标题里）', () => {
    for (const scene of SCENES) {
      for (const row of scene.world.longTasks ?? []) {
        const current = longTaskRowOf(row.unit, row.snapshot, row.stoppable).current;
        if (current === undefined) continue;
        const headline = row.snapshot.headline ?? row.target;
        expect(headline.includes(current), `${scene.id}: ${current}`).toBe(false);
      }
    }
  });

  it('★★ 同一场景里 (unit, workspace, target) 不重复：夹具不摆生产里会折成一行的多趟', () => {
    for (const scene of SCENES) {
      const seen = new Set<string>();
      for (const row of scene.world.longTasks ?? []) {
        const key = [row.unit, row.workspace, row.target].join('|');
        expect(seen.has(key), `${scene.id}: ${key}`).toBe(false);
        seen.add(key);
      }
    }
  });

  it('★★ 活着的行默认声明 stoppable；「停不下来」那条不声明（没有停止钮）', () => {
    for (const scene of SCENES) {
      for (const row of scene.world.longTasks ?? []) {
        if (scene.id === 'long-task-unstoppable') {
          expect(row.stoppable, `${scene.id}/${row.id}`).toBe(false);
          continue;
        }
        const live =
          row.status === 'running' ||
          row.status === 'stopping' ||
          row.status === 'needs-human';
        if (live) expect(row.stoppable, `${scene.id}/${row.id}`).toBe(true);
      }
    }
  });

  it('★★ 长任务场景的看板单元都在夹具客户端注册过：缺卡片时看板只剩空态', () => {
    const source = readFileSync(new URL('../../../client.js', import.meta.url), 'utf8');
    const opened = source.indexOf('var SAMPLE = [');
    const sample = source.slice(opened, source.indexOf('];', opened));
    const registered = new Set(Array.from(sample.matchAll(/\['([^']+)'/g), (matched) => matched[1]));
    const units = SCENES.filter((scene) => scene.group === '长任务').flatMap((scene) =>
      scene.world.workspaces.flatMap((workspace) => workspace.units.map((unit) => unit.unit)),
    );

    expect(opened).toBeGreaterThan(-1);
    expect(units.length).toBeGreaterThan(0);
    for (const unit of units) expect(registered.has(unit), unit).toBe(true);
    expect(source).toContain('components.LongTaskSection');
    expect(source).toContain("{ unit: id, workspace: null, t: props.t }");
  });

  it('★★ 启动页穷举浏览器通道每一档：正常 / 未连接 / 版本不一致 / 不兼容 / 服务未启动 / 服务版本 / 待选账号 / 未知', () => {
    const scenes = SCENES.filter((scene) => scene.group === '启动页');
    const preflightOf = (id: string) => {
      const scene = scenes.find((one) => one.id === id);
      expect(scene, id).toBeDefined();
      return scene?.world.machine.preflight;
    };
    const bridgeOf = (id: string) =>
      preflightOf(id)?.steps.find((one) => one.id === 'bridge');

    expect(preflightOf('boot-ready')?.bridgeIssues).toBeUndefined();
    expect(preflightOf('boot-warn-extension')?.bridgeIssues).toEqual(['extension']);

    const version = preflightOf('boot-warn-extension-version');
    expect(version?.phase).toBe('ready');
    expect(version?.bridgeIssues).toBeUndefined();
    expect(bridgeOf('boot-warn-extension-version')?.status).toBe('warn');

    expect(preflightOf('boot-warn-bridge-incompatible')?.bridgeIssues).toEqual(['extension-incompatible']);
    expect(bridgeOf('boot-warn-bridge-incompatible')?.status).toBe('failed');
    expect(preflightOf('boot-warn-daemon')?.bridgeIssues).toContain('daemon');
    expect(preflightOf('boot-warn-daemon-stale')?.bridgeIssues).toEqual(['daemon-stale']);
    expect(bridgeOf('boot-warn-daemon-stale')?.command).toContain('daemon stop');
    expect(preflightOf('boot-warn-profile')?.bridgeIssues).toEqual(['profile']);
    expect(preflightOf('boot-warn-profile-stale')?.bridgeIssues).toEqual(['profile-stale']);
    expect(bridgeOf('boot-warn-profile-stale')?.command).toContain('profile list');
    expect(preflightOf('boot-warn-bridge-unknown')?.bridgeIssues).toEqual(['unknown']);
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
    ];
    const byId = new Map(SCENES.map((scene) => [scene.id, scene]));
    const missing: string[] = [];
    for (const [item, id] of coverage) {
      const scene = byId.get(id);
      if (scene === undefined) {
        missing.push(`${item}: ${id}`);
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
      expect(listed, `${scene.id} 不在审计清单里（要么进 coverage，要么进 extras）`).toBe(true);
      for (const [action, flow] of Object.entries(scene.flows ?? {})) {
        expect(action, scene.id).not.toBe('');
        if (scene.id !== 'audit-working-forever') {
          expect(
            flow.phases.some((phase) => phase.respond !== undefined),
            `${scene.id}/${action} 没有回包：用户点完会永远挂着`,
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
