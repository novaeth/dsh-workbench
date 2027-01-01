import { describe, expect, it } from 'vitest';
import type { MarketRow } from '../../market/market-rows/market-row-types';
import type { ActivityEntry } from '@dsh-workbench/shared/contract/protocol/market-activity';
import { deriveMarketDisplay, emptyMarketSnapshot, progressStepOf } from '../../market/market-rows/market-display';
import { rowOf } from '../../market/__tests__/row-fixture';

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
    const row: MarketRow = rowOf({
      id: 'argocd',
      titleKey: 'argocd',
      state: 'outdated',
      canUpdate: true,
      canUninstall: true,
      pkg: '@acme/module-argocd',
    });
    const snapshot = {
      ...emptyMarketSnapshot(),
      serverNow: 10,
      activity: [
        {
          requestId: 'r1',
          target: 'spec:git+ssh://example/market.git#abc&path:/artifacts/@acme/module-argocd',
          kind: 'updating',
          status: 'working',
          landing: 'none',
          startedAt: 5,
          progress: STEP,
        },
      ],
    } as Parameters<typeof deriveMarketDisplay>[0]['snapshot'];

    const display = deriveMarketDisplay({ snapshot, facts: { clientSessionStartedAt: 0 }, rows: [row] });

    expect(display.progress.get('unit:argocd')?.step).toEqual(STEP);
  });

  it('★ 落地确认算最后一步，不另起检查文案', () => {
    const entry = { status: 'awaiting-landing', progress: { ...STEP, total: 2 } } as ActivityEntry;
    expect(progressStepOf(entry)).toMatchObject({ done: 2, total: 2, stage: 'landing' });
  });
});
