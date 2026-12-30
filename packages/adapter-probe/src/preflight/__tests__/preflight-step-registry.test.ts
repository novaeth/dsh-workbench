import { describe, expect, it } from 'vitest';
import {
  patchPreflightStep,
  preflightSkipOf,
  preflightStepOrder,
  preflightStepsOf,
  type PreflightStepPresence,
} from '../preflight-step-registry.js';
import type { PreflightStep } from '@dsh-workbench/shared/host-internal/supply';

const ALL: PreflightStepPresence = {
  toolchain: true,
  runtime: true,
  runtimeLabel: '运行时',
  host: true,
  cli: true,
  bridge: true,
  diy: true,
  warm: true,
};

describe('启动体检步骤登记表', () => {
  it('顺序沿用现状：toolchain → runtime → host → cli → bridge → diy → warm', () => {
    expect(preflightStepOrder()).toEqual(['toolchain', 'runtime', 'host', 'cli', 'bridge', 'diy', 'warm']);
  });

  it('按注入条件与顺序产出步骤，runtime 带标签', () => {
    expect(preflightStepsOf(ALL).map((step) => step.id)).toEqual(preflightStepOrder());
    expect(preflightStepsOf(ALL).find((step) => step.id === 'runtime')?.label).toBe('运行时');

    const partial = preflightStepsOf({
      toolchain: false,
      runtime: true,
      host: false,
      cli: true,
      bridge: false,
      diy: true,
      warm: false,
    });
    expect(partial.map((step) => step.id)).toEqual(['runtime', 'cli', 'diy']);
  });

  it('only 派生：只跳过目标步骤之前的那些', () => {
    const skip = preflightSkipOf('cli');
    expect(['toolchain', 'runtime', 'host'].map(skip)).toEqual([true, true, true]);
    expect(['cli', 'bridge', 'diy', 'warm'].map(skip)).toEqual([false, false, false, false]);
    expect(preflightSkipOf(undefined)('toolchain')).toBe(false);
  });

  it('patchStep 派生：只改匹配的那一步', () => {
    const steps: readonly PreflightStep[] = preflightStepsOf(ALL);
    const patched = patchPreflightStep(steps, 'cli', { status: 'running', log: ['> check'] });

    expect(patched.find((step) => step.id === 'cli')).toMatchObject({ status: 'running', log: ['> check'] });
    expect(patched.find((step) => step.id === 'bridge')?.status).toBe('pending');
  });
});
