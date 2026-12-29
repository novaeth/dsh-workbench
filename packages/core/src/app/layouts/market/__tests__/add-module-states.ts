import type { InstallFailure } from '@dsh-workbench/shared';
import type {
  BundleChange,
  BundleInspectProblem,
  BundleSupplyPayload,
} from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type {
  AddModulePhase,
  AddModulePreview,
  AddModuleProblem,
  AddModuleState,
} from '../add/use-add-module';
import type { AddModuleResultView } from '../add/AddModuleStages';
import type { MarketAddTask, MarketAddTaskOutcome } from '../../rightbar/market-detail/market-add-task-types';

export type AddModuleMockPhase = AddModulePhase | 'installing' | 'result';

export interface AddModuleMock {
  readonly id: string;
  readonly label: string;
  readonly phase: AddModuleMockPhase;
  readonly spec: string;
  readonly guideOpen?: boolean;
  readonly problem?: AddModuleProblem;
  readonly preview?: AddModulePreview;
  readonly outcome?: MarketAddTaskOutcome;
  readonly failure?: string;
  readonly installFailure?: InstallFailure;
}

function change(over: Partial<BundleChange>): BundleChange {
  return { application: 'applied', stage: 'install', changed: true, target: '@dsh-workbench/module-hello', ...over };
}

function outcome(
  over: Partial<BundleChange>,
  supply: BundleSupplyPayload = { state: 'installed' },
): MarketAddTaskOutcome {
  return {
    change: change(over),
    module: { kind: 'module', pkg: '@dsh-workbench/module-hello', unit: 'hello', version: '0.1.2' },
    supply,
  };
}

function refused(problem: BundleInspectProblem, reason = ''): AddModuleMock {
  return {
    id: `refused-${problem}`,
    label: `预检拒：${problem}`,
    phase: 'idle',
    spec: '@dsh-workbench/module-nope',
    problem: { problem, reason },
  };
}

function modulePreview(over: {
  readonly name: string;
  readonly version?: string;
  readonly description?: string;
  readonly source: AddModulePreview['source'];
}): AddModulePreview {
  return { kind: 'module', version: '', description: '', origins: [], ...over };
}

function previewMock(
  id: string,
  label: string,
  spec: string,
  preview: AddModulePreview,
): AddModuleMock {
  return { id, label, phase: 'preview', spec, preview };
}

export const ADD_MODULE_MOCKS: readonly AddModuleMock[] = [
  { id: 'empty', label: '刚打开', phase: 'idle', spec: '' },
  { id: 'typed', label: '填了包名', phase: 'idle', spec: '@dsh-workbench/module-hello' },
  { id: 'guide', label: '展开了示例', phase: 'idle', spec: '', guideOpen: true },
  { id: 'inspecting', label: '正在预检', phase: 'inspecting', spec: '@dsh-workbench/module-hello' },
  refused('invalid-spec'),
  refused('already-installed', '已经在 profile 里：@dsh-workbench/module-hello@0.1.2'),
  refused('not-found'),
  refused('not-a-package'),
  refused('not-a-bundle'),
  refused('not-a-module-or-plugin', '这个包既不是工作台的模块，也不是运行时的插件，装了也用不上'),
  refused('network', 'getaddrinfo ENOTFOUND registry.example.com'),
  refused('unknown', 'pnpm 的返回码是 1'),
  previewMock('preview', '预览（可装）', '@dsh-workbench/module-hello', modulePreview({
    name: '@dsh-workbench/module-hello',
    version: '0.1.2',
    description: '最小样本模块：一枚「你好」卡片',
    source: { kind: 'registry', registry: 'registry.npmmirror.com' },
  })),
  previewMock('preview-no-source', '预览（问不出源）', '@dsh-workbench/module-hello', modulePreview({
    name: '@dsh-workbench/module-hello',
    source: { kind: 'registry', registry: '' },
  })),
  previewMock(
    'preview-git',
    '预览（Git 来源）',
    'git+ssh://git@git.example.com/acme/dsh-workbench-market.git#e87c7a16fa5&path:/artifacts/@acme/module-wallet-details',
    modulePreview({
      name: '@acme/module-wallet-details',
      version: '1.4.0',
      description: '钱包明细看板：按日汇总，点开看流水',
      source: {
        kind: 'git',
        repo: 'git.example.com/acme/dsh-workbench-market',
        ref: 'e87c7a1',
        refKind: 'commit',
        dir: 'artifacts/@acme/module-wallet-details',
      },
    }),
  ),
  previewMock('preview-plugin', '预览（插件）', 'acme-plugin-dashboards', {
    kind: 'plugin',
    name: 'acme-plugin-dashboards',
    version: '1.0.16',
    description: '',
    source: { kind: 'registry', registry: 'registry.npmmirror.com' },
    pluginName: 'dashboards',
    origins: [],
  }),
  { id: 'installing', label: '正在安装（可取消）', phase: 'installing', spec: '@dsh-workbench/module-hello' },
  {
    id: 'needs-approval',
    label: '安装脚本待批',
    phase: 'result',
    spec: '@dsh-workbench/module-hello',
    outcome: {
      ...outcome({
        application: 'failed',
        stage: 'install',
        errorCode: 'build-blocked',
        pendingBuilds: ['esbuild', 'sharp'],
      }),
      supply: { state: 'failed', reason: '装上之前得先允许安装脚本' },
    },
  },
  {
    id: 'failed-registry',
    label: '失败：源上没有',
    phase: 'result',
    spec: '@dsh-workbench/module-nope',
    outcome: outcome({ application: 'failed', stage: 'install', failedAt: 'registry', errorCode: 'not-found' }),
  },
  {
    id: 'failed-pnpm',
    label: '失败：pnpm 执行出错',
    phase: 'result',
    spec: '@dsh-workbench/module-hello',
    outcome: outcome({
      application: 'failed',
      stage: 'install',
      errorCode: 'operation-error',
      errorDetail: 'ERR_PNPM_FETCH_404 GET https://registry.example.com/@dsh-workbench%2Fmodule-hello: Not Found',
    }),
  },
  {
    id: 'failed-host',
    label: '失败：宿主只回了一句话（这一屏原本是空白的）',
    phase: 'result',
    spec: 'opencli-plugin-grafana',
    failure:
      '命令失败（退出码 1）：ERR_PNPM_FETCH_401 GET https://registry.example.com/opencli-plugin-grafana: Unauthorized',
    installFailure: {
      kind: 'unknown',
      command:
        "opencli plugin install 'C:\\Users\\me\\.dsh\\workbench\\opencli\\plugins-npm\\node_modules\\opencli-plugin-grafana'",
      exitCode: 1,
      output: 'ERR_PNPM_FETCH_401 GET https://registry.example.com/opencli-plugin-grafana: Unauthorized',
      current: { uid: 0, gid: 0 },
      fix: { kind: 'handoff' },
    },
  },
  { id: 'done-applied', label: '装好了（已生效）', phase: 'result', spec: '@dsh-workbench/module-hello', outcome: outcome({}) },
  {
    id: 'supply-failed',
    label: '部分成功：模块装上了，依赖没装上',
    phase: 'result',
    spec: '@dsh-workbench/module-hello',
    outcome: outcome(
      {},
      {
        state: 'failed',
        reason: '命令失败（退出码 1）：pnpm add --dir /w/libs opencli-workflow',
        need: { kind: 'lib', name: 'opencli-workflow' },
        remaining: [{ kind: 'extension', name: 'demo' }],
        cause: 'command-failed',
      },
    ),
  },
  {
    id: 'done-plugin',
    label: '装好了（插件）',
    phase: 'result',
    spec: 'acme-plugin-inventory',
    outcome: {
      change: change({ target: 'acme-plugin-inventory' }),
      module: { kind: 'unknown', pkg: 'acme-plugin-inventory' },
      supply: { state: 'no-needs' },
      plugin: { kind: 'runtime-plugin', pkg: 'acme-plugin-inventory', name: 'inventory' },
    },
  },
  {
    id: 'done-restart',
    label: '装好了（要重启，并说清是哪种：这一格是「某个已装的包换了目录」）',
    phase: 'result',
    spec: '@dsh-workbench/module-hello',
    outcome: outcome(
      { application: 'restart-required', restartReason: 'package-moved' },
      { state: 'pending-restart' },
    ),
  },
  {
    id: 'not-a-module',
    label: '装进来的不是模块',
    phase: 'result',
    spec: 'some-random-package',
    outcome: {
      change: change({ target: 'some-random-package' }),
      module: { kind: 'not-module', pkg: 'some-random-package' },
      supply: { state: 'not-a-module' },
    },
  },
  {
    id: 'cancelled',
    label: '已取消',
    phase: 'result',
    spec: '@dsh-workbench/module-hello',
    outcome: outcome({ application: 'cancelled', changed: false }, { state: 'no-needs' }),
  },
  {
    id: 'done-no-needs',
    label: '装好了（不要额外供给）',
    phase: 'result',
    spec: '@dsh-workbench/module-plain',
    outcome: {
      change: change({ target: '@dsh-workbench/module-plain' }),
      module: { kind: 'module', pkg: '@dsh-workbench/module-plain', unit: 'plain', version: '1.0.0' },
      supply: { state: 'no-needs' },
    },
  },
  {
    id: 'removed',
    label: '移除掉了',
    phase: 'result',
    spec: 'some-random-package',
    outcome: {
      change: change({ stage: 'remove', target: 'some-random-package' }),
      module: { kind: 'not-module', pkg: 'some-random-package' },
      supply: { state: 'not-a-module' },
    },
  },
];

export function mockOf(id: string): AddModuleMock {
  const mock = ADD_MODULE_MOCKS.find((one) => one.id === id);
  if (mock === undefined) throw new Error(`夹具里没有 ${id}`);
  return mock;
}

export function taskOfMock(mock: AddModuleMock): MarketAddTask | null {
  if (mock.phase === 'installing') {
    return {
      requestId: `mock:${mock.id}`,
      spec: mock.spec,
      phase: 'installing',
      since: 0,
      outcome: null,
      failure: null,
      actionFailure: null,
      late: null,
    };
  }
  if (mock.phase !== 'result') return null;
  return {
    requestId: `mock:${mock.id}`,
    spec: mock.spec,
    phase: mock.outcome === undefined ? 'failed' : 'settled',
    since: 0,
    outcome: mock.outcome ?? null,
    failure:
      mock.failure === undefined && mock.installFailure === undefined
        ? null
        : {
            message: mock.failure ?? '',
            ...(mock.installFailure === undefined ? {} : { installFailure: mock.installFailure }),
          },
    actionFailure: null,
    late: null,
  };
}

export function viewOfMock(mock: AddModuleMock): AddModuleResultView {
  const task = taskOfMock(mock);
  return {
    outcome: task?.outcome ?? null,
    failure: task?.failure?.message ?? null,
    installFailure: task?.failure?.installFailure ?? null,
    detail: task?.failure?.detail ?? null,
    builds: mock.outcome?.change.pendingBuilds ?? [],
  };
}

const frozen = (): void => {};

export function stateOfMock(base: AddModuleState, mock: AddModuleMock): AddModuleState {
  const wizardPhase = mock.phase === 'installing' || mock.phase === 'result' ? 'idle' : mock.phase;
  return {
    ...base,
    spec: mock.spec,
    guideOpen: mock.guideOpen ?? false,
    phase: wizardPhase,
    choices: base.choices,
    custom: '',
    registryOpen: false,
    problem: mock.problem ?? null,
    preview: mock.preview ?? null,
    failure: null,
    task: taskOfMock(mock),
    requestId: null,
    removing: false,
    cancelling: false,
    retryingDeps: false,
    setSpec: frozen,
    setChoice: frozen,
    setCustom: frozen,
    toggleRegistry: frozen,
    closeRegistry: frozen,
    toggleGuide: frozen,
    check: frozen,
    edit: frozen,
    install: frozen,
    cancelInstall: frozen,
    retryDeps: frozen,
    removeIt: frozen,
  };
}
