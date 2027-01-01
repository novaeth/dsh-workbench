import { describe, expect, it } from 'vitest';
import { marketWriteSettlementOf } from '../market-transaction/market-journal-facts';

describe('marketWriteSettlementOf', () => {
  it('读不到结果时只有空壳', () => {
    expect(marketWriteSettlementOf(undefined, '@t/demo')).toEqual({
      application: {},
      versions: {},
      pluginPkg: '@t/demo',
    });
  });

  it('bundle 结果从 outcome 里取结算事实', () => {
    const settled = marketWriteSettlementOf({
      kind: 'bundle',
      outcome: {
        version: '2.0.0',
        beforeVersion: '1.0.0',
        unit: 'demo',
        plugin: { pkg: '@t/bundle-plugin' },
        change: {
          application: 'installed',
          errorCode: 'E_FAIL',
          errorDetail: '装不上',
          packageResult: { command: 'npm install', exitCode: 1, output: 'boom' },
        },
      },
    });
    expect(settled).toEqual({
      application: {
        application: 'installed',
        errorCode: 'E_FAIL',
        errorDetail: '装不上',
        command: 'npm install',
        exitCode: 1,
        output: 'boom',
      },
      versions: { version: '2.0.0', beforeVersion: '1.0.0' },
      unit: 'demo',
      pluginPkg: '@t/bundle-plugin',
    });
  });

  it('module 结果从 entry 里取版本与单元，plugin 模块带出包名', () => {
    const settled = marketWriteSettlementOf({
      kind: 'module',
      entry: {
        module: { unit: 'helper', version: '3.1.0', beforeVersion: '3.0.0', kind: 'plugin', pkg: '@t/helper' },
      },
    });
    expect(settled.versions).toEqual({ version: '3.1.0', beforeVersion: '3.0.0' });
    expect(settled.unit).toBe('helper');
    expect(settled.pluginPkg).toBe('@t/helper');
  });

  it('普通模块保留 fallback 包名，previousVersion 兼容旧字段', () => {
    const settled = marketWriteSettlementOf(
      {
        module: { kind: 'module', unit: 'plain', version: '1.1.0' },
        previousVersion: '1.0.1',
        change: { packageResult: { exitCode: null } },
      },
      '@t/fallback',
    );
    expect(settled.versions).toEqual({ version: '1.1.0', beforeVersion: '1.0.1' });
    expect(settled.pluginPkg).toBe('@t/fallback');
    expect(settled.application).toEqual({ exitCode: null });
  });
});
