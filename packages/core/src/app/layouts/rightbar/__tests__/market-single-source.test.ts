import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (name: string): string => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');

const BANNED = [
  'capabilityFailed',
  'capabilityDetail',
  'readFailureSource',
  'manifestProblem',
  'pluginsFailure',
  'detailDepsUnknown',
];

describe('市场中间态单据只从 MarketDisplayState 来', () => {
  it('显示面不再接读失败 props', () => {
    for (const name of ['MarketView.tsx', 'market-body.tsx', 'market-scene-view.tsx']) {
      const source = read(name);
      for (const prop of BANNED) {
        expect(source, `${name} 仍出现 ${prop}`).not.toContain(prop);
      }
    }
  });

  it('失败卡与依赖未知都从 display 取', () => {
    const scene = read('market-scene-view.tsx');
    expect(scene).toContain('problems.capability');
    expect(scene).toContain('depsUnknownOf');
    const body = read('market-body.tsx');
    expect(body).toContain('problems?.list');
    expect(body).toContain('problemCardOf');
  });
});
