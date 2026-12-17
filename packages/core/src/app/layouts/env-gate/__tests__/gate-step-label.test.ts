import { describe, expect, it } from 'vitest';
import { en, zh, type Translate } from '@dsh-workbench/shared';
import type { PreflightSnapshot, PreflightStep } from '@dsh-workbench/shared/host';
import { gateHintOf, stepDetailText, stepLabelText } from '../gate-text';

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
  return { phase: 'checking', steps: [], at: 0, ...extra };
}

function stepOf(id: PreflightStep['id'], extra: Partial<PreflightStep> = {}): PreflightStep {
  return { id, status: 'running', ...extra };
}

describe('启动检查的后台工具那一行', () => {
  it('★ 行名说的是这件东西，不写「安装」，免得每次启动都像在装一遍', () => {
    expect(stepLabelText(stepOf('cli', { task: 'check' }), t)).toBe('准备后台工具');
    expect(stepLabelText(stepOf('cli', { task: 'check' }), ten)).toBe('Prepare background tools');
  });

  it('★ 跑着的时候说清这一步到底在做什么', () => {
    expect(stepDetailText(stepOf('cli', { task: 'check' }), snapshotOf(), t)).toBe('正在检查版本');
    expect(stepDetailText(stepOf('cli', { task: 'install' }), snapshotOf(), t)).toBe('首次安装中');
    expect(stepDetailText(stepOf('cli', { task: 'update' }), snapshotOf(), t)).toBe('正在更新');
  });

  it('★ 英文同构', () => {
    expect(stepDetailText(stepOf('cli', { task: 'check' }), snapshotOf(), ten)).toBe('Checking the version');
    expect(stepDetailText(stepOf('cli', { task: 'install' }), snapshotOf(), ten)).toBe('Installing for the first time');
  });

  it('★ 更新没成、还在用旧版时，行上不留一个没解释的感叹号', () => {
    expect(stepDetailText(stepOf('cli', { status: 'warn', detail: '升级没成：EACCES' }), snapshotOf(), t)).toBe(
      '更新还没有生效',
    );
  });

  it('★ 其它行跑着的时候不加话，进度由左边的转圈说', () => {
    expect(stepDetailText(stepOf('bridge'), snapshotOf(), t)).toBe('');
  });

  it('★ 安装那一屏的提示跟着动作走：全新安装才说首次要下载，更新不说首次', () => {
    expect(gateHintOf(snapshotOf({ phase: 'installing', steps: [stepOf('cli', { task: 'install' })] }), t)).toBe(
      '正在安装后台工具。首次安装需要下载，可能需要一些时间。',
    );
    expect(gateHintOf(snapshotOf({ phase: 'installing', steps: [stepOf('cli', { task: 'update' })] }), t)).toBe(
      '正在更新后台工具。可能需要一些时间。',
    );
  });
});
