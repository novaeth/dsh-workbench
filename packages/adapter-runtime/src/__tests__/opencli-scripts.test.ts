import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkVersionRange } from '@dsh-workbench/shared/host-internal/runtime';
import { rangeSatisfiedOf } from '../../../../scripts/ci/opencli-compat.mjs';
import { comparatorSetsOf, jsonOf, ownerConstants } from '../../../../scripts/ci/opencli-constants.mjs';
import { OPENCLI_PIN, OPENCLI_SUPPORTED_RANGE } from '../foundation/opencli-identity.js';

const CONSTANTS_FILE = new URL('../../../../scripts/ci/opencli-constants.json', import.meta.url);

function verdictOf(sets: unknown, version: string): string {
  const satisfied = rangeSatisfiedOf(sets, version);
  if (satisfied === undefined) return 'malformed';
  return satisfied ? 'satisfied' : 'unsatisfied';
}

describe('scripts 的 opencli 兼容判定与 shared 同源', () => {
  const ranges = [
    '<3.0.0',
    '>=2.2.0',
    '^1.2.0',
    '~1.2.0',
    '>=2.2.0 <3.0.0',
    '>=1.0.0 || <0.5.0',
    '>=2.2.0-rc.1',
    '<=2.3.0',
    '1.2.x',
    '2.2.0',
    '>2.0.0 <2.2.0 || >=3.0.0',
    'nonsense',
  ];
  const versions = [
    '2.2.0',
    '2.2.1',
    '2.3.0',
    '3.0.0',
    '1.2.0',
    '1.2.9',
    '2.0.0',
    '0.4.9',
    '2.2.0-rc.1',
    'v2.2.0',
    '2.2',
    '',
    'nonsense',
  ];

  it('矩阵：< / >= / ^ / ~ / 复合 / || / 预发布 都与 checkVersionRange 一致', () => {
    for (const range of ranges) {
      const sets = comparatorSetsOf(range);
      for (const version of versions) {
        expect(verdictOf(sets, version), `${range} @ ${version}`).toBe(checkVersionRange(range, version));
      }
    }
  });

  it('生成并入库的 JSON 与 owner 源一致', async () => {
    const expected = await ownerConstants();
    const raw = readFileSync(CONSTANTS_FILE, 'utf8');
    expect(JSON.parse(raw)).toEqual(expected);
    expect(raw).toBe(jsonOf(expected));
  });

  it('JSON 里的 pin / supportedRange / 扩展 compatRange 来自 owner 与 vendor 事实', async () => {
    const stored = JSON.parse(readFileSync(CONSTANTS_FILE, 'utf8'));
    expect(stored.pin).toBe(OPENCLI_PIN);
    expect(stored.supportedRange).toBe(OPENCLI_SUPPORTED_RANGE);
    expect(stored.extensionCompatRange).not.toBe('');
    expect(JSON.stringify(stored.supportedSets)).toBe(JSON.stringify(comparatorSetsOf(OPENCLI_SUPPORTED_RANGE)));
  });
});
