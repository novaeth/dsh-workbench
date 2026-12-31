import { describe, expect, it } from 'vitest';
import { capabilityOf, libNeedOf, manifestOf, needStateOf } from '@dsh-workbench/shared/testing';
import type { NeedStatus } from '@dsh-workbench/shared';
import { sharedDependencies } from '@/modules/panels/model/market-transaction/market-dependency';
import { sharedRows } from '@/app/layouts/rightbar/market-detail/market-shared-rows';

const LIB = libNeedOf('shared-pkg', {
  version: '1.0.0',
  purpose: '共用',
  sources: [{ kind: 'npm', package: 'shared-pkg', registryDefault: 'https://r.invalid/' }],
});

function both(statuses: readonly [NeedStatus, NeedStatus]) {
  const manifests = [manifestOf({ id: 'a', needs: [LIB] }), manifestOf({ id: 'b', needs: [LIB] })];
  const capabilities = new Map([
    ['a', capabilityOf('a', [needStateOf(LIB, statuses[0])])],
    ['b', capabilityOf('b', [needStateOf(LIB, statuses[1])])],
  ]);
  const host = sharedDependencies({ manifests, capabilities })[0];
  const rows = sharedRows(manifests, Object.fromEntries(capabilities));
  return { host, ui: rows[0] };
}

describe('共享依赖 parity：宿主 sharedDependencies 与界面 sharedRows 同一口径', () => {
  it.each([
    [['ok', 'ok'], 'ok', 'installed'],
    [['ok', 'unchecked'], 'unchecked', 'unchecked'],
    [['outdated', 'missing'], 'missing', 'missing'],
    [['unsatisfied', 'outdated'], 'unsatisfied', 'unsatisfied'],
  ] as const)('★ %j → 宿主 %s / 界面 %s', (statuses, hostStatus, uiState) => {
    const { host, ui } = both(statuses);
    expect(host?.status).toBe(hostStatus);
    expect(ui?.state).toBe(uiState);
    expect(ui?.id).toBe(host?.id);
    expect(ui?.usedByKeys).toHaveLength(host?.usedBy.length ?? 0);
    const expectedVersion =
      host?.installed === undefined && host?.latest === undefined
        ? undefined
        : {
            ...(host?.installed === undefined ? {} : { installed: host.installed }),
            ...(host?.latest === undefined ? {} : { latest: host.latest }),
          };
    expect(ui?.version).toEqual(expectedVersion);
  });
});
