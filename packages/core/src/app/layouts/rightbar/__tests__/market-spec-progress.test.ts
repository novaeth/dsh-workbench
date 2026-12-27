import { describe, expect, it } from 'vitest';
import type { MarketRow } from '../market-rows/market-row-types';
import type { MarketProgress } from '../market-rows/market-display-types';
import type { ActivityEntry } from '@dsh-workbench/shared/contract/protocol/market-activity';
import { aliasSpecProgress, progressStepOf } from '../market-rows/market-display';
import { rowOf } from './row-fixture';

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
      ['spec:git+ssh://example/market.git#abc&path:/artifacts/@acme/module-argocd', entry],
    ]);
    const row: MarketRow = rowOf({
      id: 'argocd',
      titleKey: 'argocd',
      state: 'outdated',
      canUpdate: true,
      canUninstall: true,
      pkg: '@acme/module-argocd',
    });

    aliasSpecProgress(progress, [row]);

    expect(progress.get('unit:argocd')?.step).toEqual(STEP);
  });

  it('★ 落地确认算最后一步，不另起检查文案', () => {
    const entry = { status: 'awaiting-landing', progress: { ...STEP, total: 2 } } as ActivityEntry;
    expect(progressStepOf(entry)).toMatchObject({ done: 2, total: 2, stage: 'landing' });
  });
});
