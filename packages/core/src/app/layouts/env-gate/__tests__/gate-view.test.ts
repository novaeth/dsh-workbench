import { describe, expect, it } from 'vitest';
import { en, zh, type Translate } from '@dsh-workbench/shared';
import { bridgeFixOf } from '@dsh-workbench/shared/host-internal/platform';
import type { PreflightBridgeIssue, PreflightSnapshot, PreflightStep } from '@dsh-workbench/shared/host-internal/supply';
import { hostLabel } from '@/app/layouts/host-requirement';
import { gateViewOf, type GateViewEnv } from '../gate-view';
import { STEP_PRESENTATION } from '../step-presentation';

function translatorOf(dict: Readonly<Record<string, string>>): Translate {
  return (key, params) => {
    const template = dict[key] ?? key;
    return Object.entries(params ?? {}).reduce(
      (text, [name, value]) => text.replace(`{${name}}`, String(value)),
      template,
    );
  };
}

const t = translatorOf(zh as Record<string, string>);
const ten = translatorOf(en as Record<string, string>);

function snapshotOf(extra: Partial<PreflightSnapshot> = {}): PreflightSnapshot {
  return {
    phase: 'ready',
    steps: [],
    at: 0,
    paths: { workbenchRoot: '/tmp/wb', dshHome: '/tmp/home' },
    hostFacts: { version: '0.3.0-rc.5', from: 'DSH_VERSION', profileDir: '/tmp/home/profiles/workbench', verified: '0.4.1-alpha.1' },
    ...extra,
  };
}

function stepOf(id: PreflightStep['id'], extra: Partial<PreflightStep> = {}): PreflightStep {
  return { id, status: 'running', ...extra };
}

function bridgeStep(status: PreflightStep['status'], detail = ''): PreflightStep {
  return { id: 'bridge', status, detail };
}

const ENV: GateViewEnv = {
  deployment: 'web',
  retried: 0,
  host: hostLabel(),
  bridgeFixes: undefined,
};

function viewOf(snapshot: PreflightSnapshot, env: Partial<GateViewEnv> = {}, tr: Translate = t) {
  return gateViewOf(snapshot, { ...ENV, ...env }, tr);
}

const NEWER = { tier: 'newer' as const, runtime: '0.5.0', verified: '0.4.1-alpha.1' };
const OLDER = { ...NEWER, tier: 'older' as const, runtime: '0.3.0-rc.5', command: 'npm i -g @deepseek-ai/dsh@latest' };

describe('gateViewOf：门开不开 + 提示 + 重试从哪步起', () => {
  it('★ 就绪即撤 / 桥接坏了停住 / 没跑完接着等 / 失败停住 / DIY 或宿主有缺口停住', () => {
    expect(viewOf(snapshotOf()).action).toBe('close');
    expect(viewOf(snapshotOf({ bridgeIssues: ['extension'] })).action).toBe('hold');
    expect(viewOf({ phase: 'checking', steps: [], at: 0 }).action).toBe('wait');
    expect(viewOf({ phase: 'failed', steps: [], at: 0 }).action).toBe('hold');
    expect(viewOf(snapshotOf({ diyGap: { kind: 'older-dsh', rows: [], detail: 'x', command: 'y' } })).action).toBe('hold');
    expect(viewOf(snapshotOf({ hostGap: NEWER })).action).toBe('hold');
  });

  it('★ 门上的提示跟着原因走：只有扩展没连上才说浏览器没连', () => {
    expect(viewOf(snapshotOf({ bridgeIssues: ['extension'] })).hint).toBe(t('env.bridge.hold'));
    expect(viewOf(snapshotOf({ bridgeIssues: ['daemon-stale'] })).hint).toBe(t('env.bridge.hold.other'));
    expect(viewOf(snapshotOf({ bridgeIssues: ['profile-stale'] })).hint).toBe(t('env.bridge.hold.other'));
    expect(viewOf(snapshotOf({ bridgeIssues: ['daemon', 'extension'] })).hint).toBe(t('env.bridge.hold.other'));
    expect(viewOf(snapshotOf({ hostGap: NEWER })).hint).toBe(t('env.hostVersion.newer.why', { host: hostLabel(), runtime: '0.5.0', verified: '0.4.1-alpha.1' }));
    expect(viewOf(snapshotOf({ diyGap: { kind: 'broken-row', rows: ['a'], detail: 'x' } })).hint).toBe(t('env.diy.hold'));
    expect(viewOf({ phase: 'failed', steps: [], at: 0 }).hint).toBe(t('env.failed'));
  });

  it('★ 安装那一屏的提示跟着动作走：全新安装才说首次要下载，更新不说首次', () => {
    const installing = (task: PreflightStep['task']): string =>
      viewOf(snapshotOf({ phase: 'installing', steps: [stepOf('cli', { task })] })).hint;
    expect(installing('install')).toBe(t('env.installing'));
    expect(
      viewOf(snapshotOf({ phase: 'installing', steps: [stepOf('toolchain', { status: 'running' })] })).hint,
    ).toBe(t('env.installingToolchain'));
    expect(viewOf(snapshotOf({ phase: 'installing', steps: [stepOf('cli', { status: 'ok', task: 'install' })] })).hint).toBe(
      t('env.installing'),
    );
    expect(viewOf(snapshotOf({ phase: 'installing', steps: [stepOf('cli', { status: 'ok', task: 'check' })] })).hint).toBe(
      t('env.installing'),
    );
    expect(viewOf(snapshotOf({ phase: 'installing', steps: [stepOf('cli', { status: 'ok', task: 'update' })] })).hint).toBe(
      t('env.updating'),
    );
  });

  it('★ 重试目标：桥接问题优先，其次 DIY，再其次失败的那一步', () => {
    expect(viewOf(snapshotOf({ bridgeIssues: ['extension'], diyGap: { kind: 'broken-row', rows: [], detail: 'x' } })).retryTarget).toBe(
      'bridge',
    );
    expect(viewOf(snapshotOf({ diyGap: { kind: 'broken-row', rows: [], detail: 'x' }, steps: [stepOf('cli', { status: 'failed' })] })).retryTarget).toBe(
      'diy',
    );
    expect(viewOf(snapshotOf({ steps: [stepOf('cli', { status: 'ok' }), stepOf('host', { status: 'failed' })] })).retryTarget).toBe(
      'host',
    );
    expect(viewOf(snapshotOf()).retryTarget).toBeUndefined();
  });
});

describe('gateViewOf：步骤行（label / detail / log / mark）', () => {
  it('呈现表覆盖全部 7 步，每步都有 label 与 detail', () => {
    expect(Object.keys(STEP_PRESENTATION).sort()).toEqual([
      'bridge',
      'cli',
      'diy',
      'host',
      'runtime',
      'toolchain',
      'warm',
    ]);
    for (const row of Object.values(STEP_PRESENTATION)) {
      expect(typeof row.label).toBe('function');
      expect(typeof row.detail).toBe('function');
    }
  });

  it('★ 行名说的是这件东西，不写「安装」；运行中只说清这一步在做什么', () => {
    const view = viewOf(
      snapshotOf({
        phase: 'checking',
        steps: [
          stepOf('cli', { status: 'running', task: 'check' }),
          stepOf('cli', { status: 'running', task: 'install' }),
          stepOf('cli', { status: 'running', task: 'update' }),
        ],
      }),
    );
    expect(view.steps.map((step) => step.label)).toEqual([t('env.step.runtime'), t('env.step.runtime'), t('env.step.runtime')]);
    expect(view.steps.map((step) => step.detail)).toEqual([
      t('env.runtime.checking'),
      t('env.runtime.installing'),
      t('env.runtime.updating'),
    ]);
    expect(view.steps.map((step) => step.mark)).toEqual(['▸', '▸', '▸']);
  });

  it('★ 英文同构：后台工具行的三种运行文案各有对应英文', () => {
    const view = viewOf(
      snapshotOf({
        phase: 'checking',
        steps: [stepOf('cli', { status: 'running', task: 'check' }), stepOf('cli', { status: 'running', task: 'install' })],
      }),
      {},
      ten,
    );
    expect(view.steps.map((step) => step.detail)).toEqual(['Checking the version', 'Installing for the first time']);
  });

  it('★ 其它行跑着的时候不加话；失败的桥接只在扩展版本不兼容时给那句', () => {
    const running = viewOf(snapshotOf({ phase: 'checking', steps: [stepOf('bridge')] }));
    expect(running.steps[0]?.detail).toBe('');
    const failed = viewOf(
      snapshotOf({
        phase: 'failed',
        steps: [bridgeStep('failed')],
        bridgeIssues: ['extension-incompatible'],
      }),
    );
    expect(failed.steps[0]?.detail).toBe(t('env.bridge.incompatible.short'));
    expect(failed.steps[0]?.mark).toBe('×');
  });

  it('★ 桥接每种故障各说各的，并统一按修复卡的优先级取第一个', () => {
    const detail = (issues: readonly PreflightBridgeIssue[]): string =>
      viewOf(snapshotOf({ bridgeIssues: [...issues], steps: [bridgeStep('warn')] })).steps[0]?.detail ?? '';
    expect(viewOf(snapshotOf({ steps: [bridgeStep('ok')] })).steps[0]?.detail).toBe(t('env.bridge.ok'));
    expect(detail([])).toBe(t('env.bridge.drift'));
    expect(detail(['extension'])).toBe(t('env.bridge.short'));
    expect(detail(['daemon', 'extension'])).toBe(t('env.bridge.daemon'));
    expect(detail(['profile', 'extension'])).toBe(t('env.bridge.short'));
    expect(detail(['profile', 'extension-incompatible'])).toBe(t('env.bridge.incompatible.short'));
    expect(detail(['daemon-stale'])).toBe(t('env.bridge.daemonStale'));
    expect(detail(['profile-stale'])).toBe(t('env.bridge.profile'));
    expect(detail(['unknown'])).toBe(t('env.bridge.notReady'));
  });

  it('★ 两语同构：桥接各故障英文也各说各的', () => {
    const detail = (issues: readonly PreflightBridgeIssue[]): string =>
      viewOf(snapshotOf({ bridgeIssues: [...issues], steps: [bridgeStep('warn')] }), {}, ten).steps[0]?.detail ?? '';
    expect(detail(['extension-incompatible'])).toBe('Extension version incompatible');
    expect(detail(['extension'])).toBe('Not connected');
    expect(detail(['daemon-stale'])).toBe('Background service needs a restart');
    expect(detail(['profile-stale'])).toBe('Choose a browser account');
  });

  it('★ host 行三种状态各有一句话；toolchain / diy / warm 的 ok 与 warn 分明；log 有则优先取 log', () => {
    const hostView = viewOf(
      snapshotOf({
        steps: [
          stepOf('host', { status: 'ok' }),
          stepOf('host', { status: 'warn' }),
        ],
        hostGap: NEWER,
      }),
    );
    expect(hostView.steps[0]?.detail).toBe(t('env.runtime.ok'));
    expect(hostView.steps[1]?.detail).toBe(t('env.hostVersion.newer'));
    expect(viewOf(snapshotOf({ hostGap: OLDER, steps: [stepOf('host', { status: 'warn' })] })).steps[0]?.detail).toBe(
      t('env.hostVersion.older'),
    );
    const others = viewOf(
      snapshotOf({
        steps: [
          stepOf('toolchain', { status: 'ok' }),
          stepOf('toolchain', { status: 'warn' }),
          stepOf('diy', { status: 'ok' }),
          stepOf('diy', { status: 'warn' }),
          stepOf('warm', { status: 'ok', detail: '3' }),
          stepOf('warm', { status: 'warn' }),
          stepOf('bridge', { status: 'warn', log: ['a', 'b'], detail: 'ignored' }),
          stepOf('runtime', { status: 'ok', label: '自定义' }),
        ],
      }),
    );
    expect(others.steps.map((step) => step.detail)).toEqual([
      t('env.toolchain.ok'),
      t('env.toolchain.warn'),
      t('env.diy.ok'),
      t('env.diy.short'),
      t('env.warm.done', { n: '3' }),
      t('env.warm.short'),
      t('env.bridge.drift'),
      '',
    ]);
    expect(others.steps[6]?.log).toBe('a\nb');
    expect(others.steps[6]?.expandable).toBe(true);
    expect(others.steps[7]?.label).toBe('自定义');
  });
});

describe('gateViewOf：卡片（修复卡 / DIY / 宿主版本 / 兜底）', () => {
  it('★ 失败的修复卡按 guidance 给原因与步骤，带命令时附带 note', () => {
    const failed = viewOf(
      snapshotOf({
        phase: 'failed',
        guidance: 'install',
        failure: 'permission',
        steps: [stepOf('cli', { status: 'failed', command: 'pnpm i -g @deepseek-ai/dsh' })],
      }),
    );
    expect(failed.cards.failure?.actions).toEqual(['retry', 'skip']);
    expect(failed.cards.failure?.methods?.[0]?.steps[0]).toEqual({
      text: t('env.fix.runCommand'),
      command: 'pnpm i -g @deepseek-ai/dsh',
    });
    expect(failed.cards.failure?.methods?.[0]?.steps[1]).toEqual({ text: t('env.fix.permission') });
    expect(failed.cards.failure?.note).toBe(t('env.fix.note'));
    expect(failed.cards.failure?.reason).toBe(t('env.fix.why'));

    const noCommand = viewOf(snapshotOf({ phase: 'failed', guidance: 'path' }));
    expect(noCommand.cards.failure?.methods?.[0]?.steps[0]?.text).toBe(t('env.fix.stepPath'));
    expect(noCommand.cards.failure?.note).toBeUndefined();
    expect(viewOf(snapshotOf()).cards.failure).toBeUndefined();
  });

  it('★ 扩展问题的修复卡：本地目录给四步 + open 标记；带可唤醒才多给「唤醒」', () => {
    const withDir = viewOf(
      snapshotOf({
        bridgeIssues: ['extension'],
        extensionDir: '/tmp/ext',
        canWakeBrowser: true,
        steps: [stepOf('bridge', { status: 'warn' })],
      }),
    );
    expect(withDir.cards.bridge?.actions).toEqual(['wake', 'retry', 'skip']);
    expect(withDir.cards.bridge?.methodHint).toBe(t('env.fix.pickExtension'));
    const method = withDir.cards.bridge?.methods?.[0];
    expect(method?.title).toBe(t('env.bridge.extension.local'));
    expect(method?.steps.map((step) => step.open)).toEqual(['extensions', undefined, undefined, undefined]);
    expect(method?.steps[3]?.command).toBe('/tmp/ext');
  });

  it('★ 扩展版本不兼容：卡上给两条确认步骤（带/不带目标版本）', () => {
    const withTarget = viewOf(
      snapshotOf({ bridgeIssues: ['extension-incompatible'], extensionTarget: '1.0.27', steps: [bridgeStep('warn')] }),
    );
    expect(withTarget.cards.bridge?.reason).toBe(t('env.bridge.incompatible.why'));
    expect(withTarget.cards.bridge?.methods?.[0]?.steps[2]?.text).toBe(
      t('env.bridge.incompatible.confirm', { version: '1.0.27' }),
    );
    const withoutTarget = viewOf(snapshotOf({ bridgeIssues: ['extension-incompatible'], steps: [bridgeStep('warn')] }));
    expect(withoutTarget.cards.bridge?.methods?.[0]?.steps[2]?.text).toBe(t('env.bridge.incompatible.confirmAny'));
  });

  it('★ 修复卡按 daemon-stale / profile-stale 取各自的原因与命令', () => {
    const fixes = {
      daemonStale: { text: { zh: '后台服务版本不一致', en: 'Background service version differs' } },
      stale: { text: { zh: '默认浏览器账号失效', en: 'The default browser account is stale' } },
    };
    const daemon = viewOf(
      snapshotOf({
        bridgeIssues: ['daemon-stale'],
        steps: [stepOf('bridge', { status: 'warn', command: 'opencli daemon stop && opencli daemon restart' })],
      }),
      { bridgeFixes: fixes },
    );
    const profile = viewOf(
      snapshotOf({
        bridgeIssues: ['profile-stale'],
        steps: [stepOf('bridge', { status: 'warn', command: 'opencli profile list' })],
      }),
      { bridgeFixes: fixes },
    );
    expect(daemon.cards.bridge?.reason).toBe('后台服务版本不一致');
    expect(JSON.stringify(daemon.cards.bridge?.methods)).toContain('daemon stop');
    expect(profile.cards.bridge?.reason).toBe('默认浏览器账号失效');
    expect(JSON.stringify(profile.cards.bridge?.methods)).toContain('profile list');
  });

  it('★ 多问题同时在：修复卡原因与命令出自同一主诉（daemon 先于 profile）', () => {
    const fixes = {
      daemon: { text: { zh: '后台服务没在跑', en: 'The background service is not running' } },
      profile: { text: { zh: '多个浏览器账号同时连着', en: 'Multiple browser profiles are connected' } },
    };
    const issues: readonly PreflightBridgeIssue[] = ['profile', 'daemon'];
    const view = viewOf(
      snapshotOf({
        bridgeIssues: issues,
        steps: [stepOf('bridge', { status: 'warn', command: bridgeFixOf('opencli', issues, 'linux') })],
      }),
      { bridgeFixes: fixes },
    );

    expect(view.cards.bridge?.reason).toBe('后台服务没在跑');
    expect(view.cards.bridge?.methods?.[0]?.steps[0]?.command).toBe("'opencli' daemon restart");
  });

  it('★ 认不出的桥接问题换成兜底卡：带事实、可复制提示词与完整证据；认得出的不触发', () => {
    const view = viewOf(
      snapshotOf({
        steps: [stepOf('bridge', { status: 'warn', detail: 'Something unexpected\n更多输出' })],
        bridgeIssues: ['unknown'],
      }),
      { retried: 2 },
    );
    const card = view.cards.bridge;
    expect(card?.actions).toEqual(['agent', 'retry', 'skip']);
    expect(card?.facts?.join('\n')).toContain(t('env.bridge.unknown'));
    expect(card?.prompt ?? '').toContain('位置：准备工作台 · 连接浏览器');
    expect(card?.prompt ?? '').toContain('已经试过：重试 2 次。');
    expect(card?.prompt ?? '').toContain('未能识别的问题：Something unexpected');
    expect(card?.prompt ?? '').toContain('证据文件：/tmp/wb/preflight.json');
    expect(card?.prompt ?? '').toContain('dsh 启动日志目录：/tmp/home/logs');
    expect(card?.prompt ?? '').toContain('工作台配置目录：/tmp/home/profiles/workbench');
    expect(card?.prompt ?? '').not.toContain('{');
    expect(card?.prompt?.split('\n').at(-1)).toBe(t('askAgent.prompt.ask'));
    expect(viewOf(snapshotOf({ bridgeIssues: ['extension'], steps: [bridgeStep('warn')] })).cards.bridge?.actions).toEqual([
      'retry',
      'skip',
    ]);
  });

  it('★ DIY 版本过低 → 确定性卡：网页版带命令，桌面版不给命令', () => {
    const gap = {
      kind: 'older-dsh' as const,
      rows: ['tool-schedule'],
      detail: 'never started',
      command: 'npm i -g @deepseek-ai/dsh@latest',
    };
    const web = viewOf(snapshotOf({ diyGap: gap, hostGap: OLDER }));
    expect(web.cards.diy?.reason).toContain('0.3.0-rc.5');
    expect(web.cards.diy?.reason).toContain('0.4.1-alpha.1');
    expect(web.cards.diy?.methods?.[0]?.steps[0]).toEqual({
      text: t('env.diy.older.step', { host: hostLabel() }),
      command: 'npm i -g @deepseek-ai/dsh@latest',
    });
    const desktop = viewOf(snapshotOf({ diyGap: gap, hostGap: OLDER }), { deployment: 'desktop' });
    expect(desktop.cards.diy?.methods?.[0]?.steps[0]?.command).toBeUndefined();
  });

  it('★ DIY 行没启动 / 名册没有 → 兜底卡：只陈述事实，提示词带证据文件与版本', () => {
    const broken = viewOf(
      snapshotOf({ diyGap: { kind: 'broken-row', rows: ['tool-schedule'], detail: 'tool-schedule: never started' } }),
    );
    expect(broken.cards.diy?.actions).toEqual(['agent', 'retry', 'skip']);
    expect(broken.cards.diy?.facts?.join('\n')).toContain('tool-schedule');
    expect(broken.cards.diy?.methods?.[0]?.steps[0]?.text).toContain('启动日志');
    expect(broken.cards.diy?.prompt).toContain('位置：准备工作台 · 检查 DIY 模式');
    expect(broken.cards.diy?.prompt).toContain('工作台配置目录：/tmp/home/profiles/workbench');

    const missing = viewOf(
      snapshotOf({ diyGap: { kind: 'preset-missing', rows: [], detail: 'preset 名单里没有 workbench-diy' } }),
    );
    expect(missing.cards.diy?.facts?.join('\n')).toContain('没有在 dsh 的模式列表里找到');
    expect(missing.cards.diy?.prompt).not.toContain('没有启动的行');

    const noBase = viewOf(
      snapshotOf({
        diyGap: {
          kind: 'no-base-mode',
          rows: [],
          detail: '官方当前没有已启用且可用的会话模式，无法派生 workbench-diy',
        },
      }),
    );
    expect(noBase.cards.diy?.facts?.join('\n')).toContain('没有已启用且可用的会话模式');
    const noBaseHint = noBase.cards.diy?.methods?.[0]?.steps[0]?.text ?? '';
    expect(noBaseHint).toContain('会话模式设置');
    expect(noBaseHint).not.toContain('重新安装');
  });

  it('★ 兜底卡英文重写不直译，且同样不带空标签', () => {
    const view = viewOf(
      snapshotOf({
        steps: [{ id: 'bridge', status: 'warn', detail: 'unexpected' }],
        bridgeIssues: ['unknown'],
      }),
      { deployment: 'desktop' },
      ten,
    );
    expect(view.cards.bridge?.prompt).toContain('Where:');
    expect(view.cards.bridge?.prompt).toContain('Unrecognized problem: unexpected');
    expect(view.cards.bridge?.prompt).not.toContain('{');
    expect(view.cards.bridge?.prompt?.split('\n').at(-1)).toBe(ten('askAgent.prompt.ask'));
  });

  it('★ 宿主版本卡：网页版给升级命令，桌面版换成不带命令的一步；原因说清两版', () => {
    const web = viewOf(snapshotOf({ hostGap: OLDER, steps: [stepOf('host', { status: 'warn' })] }));
    expect(web.cards.host?.actions).toEqual(['skip']);
    expect(web.cards.host?.reason).toBe(t('env.hostVersion.older.why', { host: hostLabel(), runtime: '0.3.0-rc.5', verified: '0.4.1-alpha.1' }));
    expect(web.cards.host?.methods?.[0]?.steps[0]).toEqual({
      text: t('env.hostVersion.older.step', { host: hostLabel() }),
      command: 'npm i -g @deepseek-ai/dsh@latest',
    });
    expect(web.cards.host?.methods?.[0]?.steps[0]?.text).toBe(`升级 ${hostLabel()}，然后重启：`);
    const desktop = viewOf(snapshotOf({ hostGap: OLDER, steps: [stepOf('host', { status: 'warn' })] }), {
      deployment: 'desktop',
    });
    expect(desktop.cards.host?.methods?.[0]?.steps[0]?.text).toBe(`升级 ${hostLabel()}，然后重启。`);
    expect(desktop.cards.host?.methods?.[0]?.steps[0]?.command).toBeUndefined();
    const newer = viewOf(snapshotOf({ hostGap: NEWER }));
    expect(newer.cards.host?.reason).toBe(t('env.hostVersion.newer.why', { host: hostLabel(), runtime: '0.5.0', verified: '0.4.1-alpha.1' }));
    expect(newer.cards.host?.methods?.[0]?.steps[0]?.command).toBeUndefined();
  });
});
