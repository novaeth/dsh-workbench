import { describe, expect, it } from 'vitest';
import type { MarketRow } from '../market-row-types';
import type { MarketProgress } from '../market-display-types';
import { aliasSpecProgress } from '../market-display';

const STEP = {
  kind: 'steps',
  done: 0,
  total: 1,
  stage: 'execute',
  action: 'install-deps',
  at: 1,
} as const;

describe('更新进度：spec activity 映射回模块行', () => {
  it('★ spec 目标上的步骤也让对应模块行看到', () => {
    const entry: MarketProgress = {
      requestId: 'r1',
      kind: 'updating',
      phase: 'working',
      slow: false,
      step: STEP,
    };
    const progress = new Map<string, MarketProgress>([
      ['spec:git+ssh://example/market.git#abc&path:/artifacts/@pagoda-dsh-workbench/module-argocd', entry],
    ]);
    const row: MarketRow = {
      id: 'argocd',
      titleKey: 'argocd',
      state: 'outdated',
      canInstall: false,
      canUpdate: true,
      canUninstall: true,
      pkg: '@pagoda-dsh-workbench/module-argocd',
    };

    aliasSpecProgress(progress, [row]);

    expect(progress.get('unit:argocd')?.step).toEqual(STEP);
  });
});
