import { describe, expect, it } from 'vitest';
import type { Translate } from '@dsh-workbench/shared';
import type { PreflightSnapshot, PreflightStep } from '@dsh-workbench/shared/host';
import { en, zh } from '@dsh-workbench/shared';
import { gateActionOf } from '../boot-gate';
import { bridgeFixOf } from '../fix-card';
import { gateHintOf, stepDetailText } from '../gate-text';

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
  return { phase: 'ready', steps: [], at: 0, ...extra };
}

function bridgeStep(status: PreflightStep['status'], detail = ''): PreflightStep {
  return { id: 'bridge', status, detail };
}

describe('启动检查的浏览器通道一档', () => {
  it('★ 正常连上显示已连接', () => {
    expect(stepDetailText(bridgeStep('ok'), snapshotOf(), t)).toBe('已连接');
  });

  it('★ 只是扩展版本对不上：显示版本不一致，不冒充未连接', () => {
    expect(stepDetailText(bridgeStep('warn', '浏览器扩展是 v1.0.22，工作台自带的是 v1.0.27'), snapshotOf(), t)).toBe(
      '扩展版本不一致',
    );
  });

  it('★ 每种故障各说各的，不再一律写未连接', () => {
    expect(stepDetailText(bridgeStep('warn'), snapshotOf({ bridgeIssues: ['extension'] }), t)).toBe('未连接');
    expect(stepDetailText(bridgeStep('warn'), snapshotOf({ bridgeIssues: ['daemon', 'extension'] }), t)).toBe(
      '后台服务未启动',
    );
    expect(stepDetailText(bridgeStep('warn'), snapshotOf({ bridgeIssues: ['profile', 'extension'] }), t)).toBe(
      '待选浏览器账号',
    );
    expect(stepDetailText(bridgeStep('warn'), snapshotOf({ bridgeIssues: ['daemon-stale'] }), t)).toBe(
      '后台服务需重启',
    );
    expect(stepDetailText(bridgeStep('warn'), snapshotOf({ bridgeIssues: ['profile-stale'] }), t)).toBe(
      '待选浏览器账号',
    );
    expect(
      stepDetailText(bridgeStep('warn'), snapshotOf({ bridgeIssues: ['extension-incompatible'] }), t),
    ).toBe('扩展版本不兼容');
    expect(stepDetailText(bridgeStep('warn'), snapshotOf({ bridgeIssues: ['unknown'] }), t)).toBe('未就绪');
    expect(stepDetailText(bridgeStep('failed'), snapshotOf({ bridgeIssues: ['extension-incompatible'] }), t)).toBe(
      '扩展版本不兼容',
    );
  });

  it('★ 扩展版本不一致不挡门；真故障才停住', () => {
    expect(gateActionOf(snapshotOf({ steps: [bridgeStep('warn')] }))).toBe('close');
    expect(gateActionOf(snapshotOf({ steps: [bridgeStep('warn')], bridgeIssues: ['extension'] }))).toBe('hold');
  });

  it('★ 门上的提示跟着原因走：只有扩展没连上才说浏览器没连', () => {
    expect(gateHintOf(snapshotOf({ bridgeIssues: ['extension'] }), t)).toBe(
      '浏览器还没有连接。请按下面的步骤修复后点击「重试」，也可以先进入工作台。',
    );
    expect(gateHintOf(snapshotOf({ bridgeIssues: ['daemon-stale'] }), t)).toContain('浏览器连接还没就绪');
    expect(gateHintOf(snapshotOf({ bridgeIssues: ['profile-stale'] }), t)).toContain('浏览器连接还没就绪');
    expect(gateHintOf(snapshotOf({ bridgeIssues: ['daemon', 'extension'] }), t)).toContain('浏览器连接还没就绪');
  });

  it('★ 修复卡按 daemon-stale / profile-stale 取各自的原因', () => {
    const fixes = {
      daemonStale: { text: { zh: '后台服务版本不一致', en: 'Background service version differs' } },
      stale: { text: { zh: '默认浏览器账号失效', en: 'The default browser account is stale' } },
    };
    const daemon = bridgeFixOf(
      snapshotOf({
        bridgeIssues: ['daemon-stale'],
        steps: [{ id: 'bridge', status: 'warn', command: 'opencli daemon stop && opencli daemon restart' }],
      }),
      t,
      fixes,
    );
    const profile = bridgeFixOf(
      snapshotOf({
        bridgeIssues: ['profile-stale'],
        steps: [{ id: 'bridge', status: 'warn', command: 'opencli profile list' }],
      }),
      t,
      fixes,
    );

    expect(daemon?.reason).toBe('后台服务版本不一致');
    expect(JSON.stringify(daemon?.methods)).toContain('daemon stop');
    expect(profile?.reason).toBe('默认浏览器账号失效');
    expect(JSON.stringify(profile?.methods)).toContain('profile list');
  });
  it('★ 两语同构：英文也是各说各的', () => {
    expect(stepDetailText(bridgeStep('warn'), snapshotOf(), ten)).toBe('Extension version differs');
    expect(stepDetailText(bridgeStep('warn'), snapshotOf({ bridgeIssues: ['extension'] }), ten)).toBe(
      'Not connected',
    );
    expect(stepDetailText(bridgeStep('warn'), snapshotOf({ bridgeIssues: ['daemon-stale'] }), ten)).toBe(
      'Background service needs a restart',
    );
    expect(stepDetailText(bridgeStep('warn'), snapshotOf({ bridgeIssues: ['profile-stale'] }), ten)).toBe(
      'Choose a browser account',
    );
  });
});
