import type { ActivityKind, LandingKind } from '@dsh-workbench/shared/contract/protocol/market-activity';
import {
  capabilityOf,
  installedModule,
  installedPlugin,
  minimalManifest,
  panelUnit,
  transport,
  workspacePanel,
  world,
  type BundleState,
  type CapabilityRow,
  type CatalogState,
  type Faults,
  type InstalledModule,
  type InstalledPluginState,
} from '@dsh-workbench/testkit';
import type { UnitManifest } from '@dsh-workbench/shared';
import type { WorkbenchSelfUpdate } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type { WorkbenchState, Writes } from '@dsh-workbench/testkit';

import type { FlowPhase, FlowWorld, LiveFlow } from './live';
import type { Scene } from './scenes';

const GROUP = '审计复现';

const NEEDS: UnitManifest['needs'] = [
  {
    kind: 'bin',
    name: 'gitops',
    purpose: '在机器上跑平台命令',
    install: { kind: 'npm', package: 'opencli-workflow', version: '^1.1.28' },
  },
  {
    kind: 'lib',
    name: 'opencli-workflow',
    purpose: '在机器上跑平台命令',
    version: '^1.1.28',
    sources: [{ kind: 'npm', package: 'opencli-workflow' }],
  },
];

function manifestOf(unit: string, needs = false): UnitManifest {
  return minimalManifest(unit, { card: { order: 10 }, ...(needs ? { needs: NEEDS } : {}) });
}

function moduleOf(
  unit: string,
  installed: string,
  latest?: string,
  over: Partial<InstalledModule> = {},
): InstalledModule {
  return installedModule(unit, {
    pkg: `@acme/${unit}`,
    title: { zh: unit.replace('fixture-', '') },
    installed,
    ...(latest === undefined ? {} : { latest }),
    manifest: manifestOf(unit),
    packageModule: true,
    installable: true,
    ...over,
  });
}

function catalogOf(units: readonly string[]): CatalogState {
  return { manifests: units.map((unit) => manifestOf(unit)), installable: [...units], refusals: [] };
}

function flowOf(
  target: string,
  kind: ActivityKind,
  landing: LandingKind,
  phases: readonly FlowPhase[],
): LiveFlow {
  return { target, kind, landing, phases };
}

function updateFlows(phases: readonly FlowPhase[]): Readonly<Record<string, LiveFlow>> {
  return {
    'update-bundle': flowOf('unit:{unit}', 'updating', 'version', phases),
    update: flowOf('unit:{unit}', 'updating', 'version', phases),
    'install-version': flowOf('unit:{unit}', 'updating', 'version', phases),
  };
}

function sceneOf(input: {
  readonly id: string;
  readonly label: string;
  readonly note: string;
  readonly modules?: readonly InstalledModule[];
  readonly plugins?: readonly InstalledPluginState[];
  readonly capabilities?: readonly CapabilityRow[];
  readonly catalog?: CatalogState;
  readonly flows?: Readonly<Record<string, LiveFlow>>;
  readonly workbench?: Partial<WorkbenchState>;
  readonly selfUpdate?: WorkbenchSelfUpdate;
  readonly faults?: Faults;
  readonly bundle?: Partial<BundleState>;
  readonly writes?: Writes;
}): Scene {
  const modules = input.modules ?? [];
  const units = modules.map((module) => module.unit);
  return {
    id: input.id,
    label: input.label,
    note: input.note,
    group: GROUP,
    ...(input.flows === undefined ? {} : { flows: input.flows }),
    world: world({
      provenance: transport('市场审计复现（2026-12-05 报告）：用户触发动作，夹具按修复后的真实时间线演到结果'),
      modules,
      plugins: input.plugins ?? [],
      capabilities: input.capabilities ?? modules.map((module) => capabilityOf(module.unit)),
      catalog: input.catalog ?? catalogOf(units),
      workspaces: [
        workspacePanel('demo', units.map((unit) => panelUnit(unit)), {
          defaults: units,
          changed: {},
          own: false,
        }),
      ],
      faults: input.faults ?? {},
      writes: input.writes ?? { provision: { kind: 'live', ms: 0 } },
      ...(input.workbench === undefined ? {} : { workbench: input.workbench }),
      ...(input.selfUpdate === undefined ? {} : { selfUpdate: input.selfUpdate }),
      ...(input.bundle === undefined ? {} : { bundle: input.bundle }),
    }),
  };
}

const HELLO_BUNDLE: Partial<BundleState> = {
  registries: { available: false, registries: null },
  inspect: {
    inspection: {
      status: 'accepted',
      kind: 'registry',
      name: '@acme/module-hello',
      version: '1.0.0',
      description: '最小样本模块',
      bundle: false,
      registry: null,
      host: 'registry.npmjs.org',
    },
  },
};

const DEPENDENCY_CAPABILITY: CapabilityRow = {
  unit: 'fixture-cmdb',
  status: 'outdated',
  needs: [
    { id: 'bin:gitops', kind: 'bin', name: 'gitops', status: 'ok', detail: 'gitops 命令在' },
    {
      id: 'lib:opencli-workflow',
      kind: 'lib',
      name: 'opencli-workflow',
      status: 'outdated',
      detail: '装的 1.1.30，源上最新 1.1.31',
      installed: '1.1.30',
      latest: '1.1.31',
      command: 'pnpm add --dir /home/you/.dsh/workbench opencli-workflow@1.1.31',
    },
  ],
};
const HELLO_WORLD = {
  kind: 'install' as const,
  unit: 'fixture-hello',
  pkg: '@acme/module-hello',
  version: '1.0.0',
};

const HELLO_CATALOG: CatalogState = {
  manifests: [manifestOf('fixture-hello')],
  installable: ['fixture-hello'],
  refusals: [],
};

function helloRespond(application: 'applied' | 'restart-required' | 'cancelled') {
  return { application, unit: 'fixture-hello', pkg: '@acme/module-hello', version: '1.0.0' };
}

function landingReadPhase(at: number): FlowPhase {
  return {
    at,
    status: 'awaiting-landing',
    respond: { application: 'applied' },
    reads: [{ purpose: 'landing', status: 'running' }],
  };
}

function helloAppliedPhase(at: number): FlowPhase {
  return { at, status: 'awaiting-landing', world: HELLO_WORLD, respond: helloRespond('applied') };
}

function appliedUpdatePhase(at: number): FlowPhase {
  return {
    at,
    status: 'awaiting-landing',
    respond: { application: 'applied' },
    world: { kind: 'update', unit: 'fixture-cmdb', version: '1.1.12' },
  };
}

function outdatedPluginPair(): readonly InstalledPluginState[] {
  return [
    installedPlugin('@acme/notes', { name: 'notes', installed: '1.0.0', latest: '1.1.0' }),
    installedPlugin('@acme/search', { name: 'search', installed: '1.0.0', latest: '1.1.0' }),
  ];
}

function reinstallFlow(): LiveFlow {
  return flowOf('unit:{unit}', 'updating', 'version', [
    {
      at: 800,
      status: 'awaiting-landing',
      respond: { application: 'applied' },
      world: { kind: 'update', unit: 'fixture-cmdb', version: '1.1.12' },
    },
    { at: 2200, status: 'succeeded', result: 'installed', version: '1.1.12' },
  ]);
}

function pluginLandedFlow(pkg: string, respondAt: number, succeededAt: number, version = '1.1.0'): LiveFlow {
  return flowOf(`plugin:${pkg}`, 'updating', 'plugin', [
    {
      at: respondAt,
      status: 'awaiting-landing',
      respond: { application: 'applied' },
      world: { kind: 'plugin', pkg, version },
    },
    { at: succeededAt, status: 'succeeded', result: 'installed', version },
  ]);
}

function sharedDependencyFlow(id: string, unit: string): LiveFlow {
  return {
    target: `shared:${id}`,
    kind: 'updating-deps',
    landing: 'shared',
    origin: `unit:${unit}`,
    phases: [
      { at: 900, status: 'awaiting-landing', respond: { application: 'applied' }, world: { kind: 'needs', unit } },
      { at: 2200, status: 'succeeded', result: 'installed' },
    ],
  };
}

function failedPhase(at: number, failure: string): FlowPhase {
  return {
    at,
    status: 'failed',
    failure,
    failureCode: 'write-failed',
    respond: { application: 'failed', errorDetail: failure },
  };
}

const CMDB_SUCCEEDED: FlowPhase = { at: 6000, status: 'succeeded', result: 'installed', version: '1.1.12' };

function appliedWorldPhase(at: number, world: FlowWorld): FlowPhase {
  return { at, status: 'awaiting-landing', world, respond: { application: 'applied' } };
}

function succeededPhase(at: number, result: 'installed' | 'removed', version?: string): FlowPhase {
  return { at, status: 'succeeded', result, ...(version === undefined ? {} : { version }) };
}

function landingTimeline(
  world: FlowWorld,
  at: number,
  doneAt: number,
  result: 'installed' | 'removed',
): readonly FlowPhase[] {
  return [appliedWorldPhase(at, world), succeededPhase(doneAt, result)];
}

interface CmdbFlow {
  readonly action: string;
  readonly target: string;
  readonly kind: ActivityKind;
  readonly landing: LandingKind;
}

function cmdbScene(input: {
  readonly id: string;
  readonly label: string;
  readonly note: string;
  readonly phases: readonly FlowPhase[];
  readonly faults?: Faults;
  readonly flow?: CmdbFlow;
}): Scene {
  const dependency = input.flow !== undefined;
  return sceneOf({
    id: input.id,
    label: input.label,
    note: input.note,
    modules: [
      moduleOf('fixture-cmdb', '1.1.10', dependency ? undefined : '1.1.12', dependency ? { manifest: manifestOf('fixture-cmdb', true) } : {}),
    ],
    ...(dependency
      ? {
          capabilities: [DEPENDENCY_CAPABILITY],
          catalog: { manifests: [manifestOf('fixture-cmdb', true)], installable: ['fixture-cmdb'], refusals: [] },
        }
      : {}),
    ...(input.faults === undefined ? {} : { faults: input.faults }),
    flows:
      input.flow === undefined
        ? updateFlows(input.phases)
        : { [input.flow.action]: flowOf(input.flow.target, input.flow.kind, input.flow.landing, input.phases) },
  });
}

function helloScene(input: {
  readonly id: string;
  readonly label: string;
  readonly note: string;
  readonly phases: readonly FlowPhase[];
}): Scene {
  return sceneOf({
    id: input.id,
    label: input.label,
    note: input.note,
    bundle: HELLO_BUNDLE,
    catalog: HELLO_CATALOG,
    flows: { 'install-bundle': flowOf('unit:fixture-hello', 'installing', 'roster', input.phases) },
  });
}

function restartInstallPhases(at: number): readonly FlowPhase[] {
  return [
    { at, status: 'awaiting-landing', world: HELLO_WORLD, respond: helloRespond('restart-required') },
    {
      at: at + 1000,
      status: 'succeeded',
      result: 'installed',
      version: '1.0.0',
      restart: { target: 'unit:fixture-hello', kind: 'module', version: '1.0.0' },
    },
  ];
}

export const MARKET_AUDIT_SCENES: readonly Scene[] = [
  sceneOf({
    id: 'audit-uninstall-lock',
    label: '卸载已装模块 · 行消失、整栏解锁',
    note: '点 jenkins 行的「卸载」并确认。接着看：行上短暂显示「正在卸载…」，约 1 秒后 jenkins 从已装清单消失；argocd 的按钮与开关随之解锁，不再留幽灵行，F5 前后一致。',
    modules: [moduleOf('fixture-argocd', '1.1.10'), moduleOf('fixture-jenkins', '1.0.0')],
    flows: {
      'remove-bundle': flowOf(
        'unit:fixture-jenkins',
        'removing',
        'removal',
        landingTimeline({ kind: 'remove', unit: 'fixture-jenkins' }, 600, 1400, 'removed'),
      ),
    },
  }),
  cmdbScene({
    id: 'audit-dependency-lock',
    label: '更新依赖 · 进度可见、落地后解锁',
    note: '点 cmdb 行的「更新依赖」。接着看：行上「正在更新…」，15 秒后会出现慢文案；约 2 秒后依赖变成最新，行与整栏恢复可用。',
    flow: { action: 'update-dependency', target: 'shared:lib:opencli-workflow', kind: 'updating-deps', landing: 'shared' },
    phases: landingTimeline({ kind: 'needs', unit: 'fixture-cmdb' }, 1200, 2400, 'installed'),
  }),
  cmdbScene({
    id: 'audit-failed-success',
    label: '更新失败 · 失败卡跨刷新保留',
    note: '点 cmdb 行的「更新」。约 2.5 秒后失败卡出现，行上不再同时「更新中」；F5 后失败卡仍在，行上仍有新版本。',
    phases: [failedPhase(2500, 'ERR_PNPM_FETCH_404 找不到 opencli-workflow@1.1.13')],
  }),
  helloScene({
    id: 'audit-cancel-install',
    label: '添加模块 · 取消后显示已取消',
    note: '点「添加模块」→ 填 @acme/module-hello → 检查 → 安装 → 立刻点「取消安装」。接着看：按钮进入「正在取消…」，结果屏显示「已取消」，模块不会出现在已装清单。',
    phases: [
      helloAppliedPhase(8000),
      succeededPhase(9000, 'installed', '1.0.0'),
      { onCancel: true, at: 800, status: 'cancelled', respond: helloRespond('cancelled') },
    ],
  }),
  helloScene({
    id: 'audit-restart-spec',
    label: '安装要求重启 · 行与徽标都提示待重启',
    note: '点「添加模块」→ 填 @acme/module-hello → 检查 → 安装。接着看：结果屏说需要重启；关掉浮层后，fixture-hello 行显示「未生效 · 重启后生效」，侧栏徽标也提示重启。',
    phases: restartInstallPhases(1500),
  }),
  helloScene({
    id: 'audit-slow-add-install',
    label: '添加模块慢装 · 切走回来还能看任务与迟到提示',
    note: '点「添加模块」→ 填 @acme/module-hello → 检查 → 安装。约 30 秒后装完（需要重启）；安装中切走再回来，页头入口还在，结果与迟到提示都不丢。',
    phases: restartInstallPhases(30000),
  }),
  cmdbScene({
    id: 'audit-landing-timeout',
    label: '落地读慢 · 不再误报失败',
    note: '点 cmdb 行的「更新」。快照每次要 2.5 秒：读不再被轮询打断，进度照常推进；约 6 秒后完成，不会出现 transport 失败卡。',
    phases: [appliedUpdatePhase(1000), CMDB_SUCCEEDED],
    faults: { 'panels/market/snapshot': { kind: 'latency', ms: 2500 } },
  }),
  cmdbScene({
    id: 'audit-unconfirmed',
    label: '落地没结论 · 保持已安装、标状态未知',
    note: '点 cmdb 行的「更新」。约 8 秒后行仍留在「已安装模块」，只标「状态未知」并保留原因；不会跳去「未就绪」，也不会像被卸载。',
    phases: [
      landingReadPhase(1000),
      { at: 8000, status: 'unconfirmed', failureCode: 'confirmation-failed', reason: 'unknown' },
    ],
  }),
  cmdbScene({
    id: 'audit-working-forever',
    label: '写不返回 · 10 分钟后标中断',
    note: '点 cmdb 行的「更新」。真实 10 分钟超时由单测覆盖；这条在夹具里直接呈现超时后的「上次操作中断」终态。',
    phases: [{ at: 300, status: 'interrupted', reason: 'timeout' }],
  }),
  cmdbScene({
    id: 'audit-poll-abort',
    label: '快照读得慢 · 轮询不再打断读',
    note: '点 cmdb 行的「更新」。快照每次 2.5 秒；读不再被 1.5 秒轮询打断，15 秒后会出现「仍在进行，可能较慢」，30 秒回包、加上快照延迟约 35 秒后完成。',
    phases: [
      {
        at: 30000,
        status: 'succeeded',
        result: 'installed',
        version: '1.1.12',
        respond: { application: 'applied' },
        world: { kind: 'update', unit: 'fixture-cmdb', version: '1.1.12' },
      },
    ],
    faults: { 'panels/market/snapshot': { kind: 'latency', ms: 2500 } },
  }),
  cmdbScene({
    id: 'audit-restart-update',
    label: '待重启的行 · 不再给更新按钮',
    note: '点 cmdb 行的「更新」。约 4 秒后行变「未生效 · 重启后生效」，更新按钮不再出现（避免重复写）。',
    phases: [
      { at: 2500, status: 'awaiting-landing', respond: { application: 'restart-required' } },
      {
        at: 4000,
        status: 'succeeded',
        result: 'installed',
        restart: { target: 'unit:{unit}', kind: 'module', version: '1.1.12' },
      },
    ],
  }),
  sceneOf({
    id: 'audit-update-all',
    label: '全部更新 · 失败汇总不再被吞',
    note: '点插件区右上角的「全部更新」。两个插件一个失败一个成功：失败那行留下错误卡（不再被下一次点击吞掉）；第二笔还在确认时「全部更新」不可点，落地后恢复。',
    plugins: outdatedPluginPair(),
    flows: {
      'update-plugin:@acme/notes': flowOf('plugin:@acme/notes', 'updating', 'plugin', [
        failedPhase(1000, 'ERR_PNPM_FETCH_404 找不到 @acme/notes@1.1.0'),
      ]),
      'update-plugin:@acme/search': pluginLandedFlow('@acme/search', 2000, 6000),
    },
  }),
  sceneOf({
    id: 'audit-reinstall-toast',
    label: '重新安装 · 成功 toast 说清是重装',
    note: '点 cmdb 行的「重新安装」（安装的 1.1.10 与声明的 1.1.12 不一致）。装完那条 toast 应该说「已重新安装」，不是「已更新」。',
    modules: [moduleOf('fixture-cmdb', '1.1.10', undefined, { declared: '1.1.12' })],
    flows: {
      'install-version': reinstallFlow(),
      'update-bundle': reinstallFlow(),
    },
  }),
  sceneOf({
    id: 'audit-build-approval',
    label: '安装脚本要批准 · 本地卡不因 journaled 丢掉',
    note: '点 cmdb 行的「更新」。宿主已经记了这次动作（journaled），但仍把待批准的构建名带回来：行上留一张「允许并更新」的卡，点它才放行；刷新后只剩普通失败行。',
    modules: [moduleOf('fixture-cmdb', '1.1.10', '1.1.12')],
    writes: {
      provision: {
        kind: 'fail',
        status: 200,
        code: 'build-blocked',
        message: '安装脚本等待批准：esbuild',
        detail: 'esbuild 需要跑安装脚本',
        journaled: true,
        requestId: 'req-build-approval',
        pendingBuilds: ['esbuild'],
      },
    },
  }),
  sceneOf({
    id: 'audit-batch-all-ok',
    label: '全部更新都成功 · 只出一条汇总',
    note: '点插件区右上角的「全部更新」。两个插件都升到 1.1.0，最后只出一条「已更新 2 个」的汇总提示；中途不弹单条成功。',
    plugins: outdatedPluginPair(),
    flows: {
      'update-plugin:@acme/notes': pluginLandedFlow('@acme/notes', 1200, 2600),
      'update-plugin:@acme/search': pluginLandedFlow('@acme/search', 1400, 3000),
    },
  }),
  sceneOf({
    id: 'audit-bin-origin',
    label: '二进制依赖更新 · 进度挂在模块行',
    note: '点 cmdb 行的「更新依赖」。更新的是一条 bin 依赖（shared:bin:gitops），它自己没有行：进度与失败按 origin 挂回 cmdb 这一行，别处不用看。',
    modules: [moduleOf('fixture-cmdb', '1.1.10', undefined, { manifest: manifestOf('fixture-cmdb', true) })],
    capabilities: [
      {
        unit: 'fixture-cmdb',
        status: 'outdated',
        needs: [
          {
            id: 'bin:gitops',
            kind: 'bin',
            name: 'gitops',
            status: 'outdated',
            detail: '装的 1.1.30，源上最新 1.1.31',
            installed: '1.1.30',
            latest: '1.1.31',
            command: 'pnpm add --dir /home/you/.dsh/workbench opencli-workflow@1.1.31',
          },
        ],
      },
    ],
    catalog: { manifests: [manifestOf('fixture-cmdb', true)], installable: ['fixture-cmdb'], refusals: [] },
    flows: {
      'update-dependency:bin:gitops': sharedDependencyFlow('bin:gitops', 'fixture-cmdb'),
      'update-dependency': sharedDependencyFlow('bin:gitops', 'fixture-cmdb'),
    },
  }),
  sceneOf({
    id: 'audit-self-update-swap',
    label: '自更新换版 · 进度与「重启后生效」不同时出现',
    note: '点工作台行的「更新」。约 1 秒时 profile 已经指到新版、marker 落「待重启」，可命令还在等重启：行上只许留「新版本已就绪，重启 {host} 后生效」那一句，右边不许再转「正在更新…」；约 3.5 秒命令回包、落地读还没确认，仍旧只留那句；约 6 秒落地读落实。',
    workbench: { pkg: '@dsh-workbench/core', installed: '1.6.5', latest: '1.6.6' },
    flows: {
      'update-workbench': flowOf('workbench:self', 'updating', 'workbench', [
        {
          at: 0,
          selfUpdate: {
            state: 'running',
            busy: true,
            from: '1.6.5',
            to: '1.6.6',
            version: '1.6.6',
            at: '2026-12-08T06:27:00.000Z',
          },
        },
        {
          at: 1200,
          workbench: { installed: '1.6.6', running: '1.6.5', latest: '1.6.6' },
          selfUpdate: {
            state: 'pending-restart',
            version: '1.6.6',
            at: '2026-12-08T06:27:56.675Z',
          },
        },
        {
          at: 3500,
          status: 'awaiting-landing',
          respond: { application: 'restart-required' },
        },
        {
          at: 6000,
          status: 'succeeded',
          result: 'installed',
          version: '1.6.6',
        },
      ]),
    },
  }),
  sceneOf({
    id: 'audit-two-failures',
    label: '两次失败 · 详情各自保留',
    note: '依次点 argocd、cmdb 两行的「更新」各失败一次，再打开 argocd 详情：详情里能看到 argocd 自己的失败卡。',
    modules: [moduleOf('fixture-argocd', '1.1.10', '1.1.12'), moduleOf('fixture-cmdb', '1.1.10', '1.1.12')],
    flows: updateFlows([failedPhase(2500, 'pnpm 退出码 1')]),
  }),
];
