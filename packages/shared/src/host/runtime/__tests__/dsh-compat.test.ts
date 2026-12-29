import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { DshHostContext } from '../../../api/dsh.js';
import {
  dshCompatibilityOf,
  dshInstallAnchorOf,
  dshRequirementKeyOf,
  dshRequirementRecordOf,
  dshRequirementsOf,
  dshUnsatisfiedOf,
  dshVersionFrom,
  dshVersionIn,
} from '../version/dsh-compat.js';

const ROOT = mkdtempSync(join(tmpdir(), 'dsh-wb-dsh-compat-'));

afterAll(() => {
  rmSync(ROOT, { recursive: true, force: true });
});

const verdictOf = (manifest: Parameters<typeof dshRequirementsOf>[0], dshVersion?: string) =>
  dshCompatibilityOf({ requirements: dshRequirementsOf(manifest), dshVersion });

describe('dsh 兼容判定：engines 优先，再看 dsh peers', () => {
  it('engines.dsh 高于当前 dsh → 不兼容；等于或低于 → 兼容', () => {
    const manifest = { name: '@dsh-workbench/core', engines: { dsh: '>=0.2.2-rc.2' } };
    expect(verdictOf(manifest, '0.2.2-rc.1').verdict).toBe('incompatible');
    expect(verdictOf(manifest, '0.2.2-rc.2').verdict).toBe('compatible');
    expect(verdictOf(manifest, '0.3.0').verdict).toBe('compatible');
  });

  it('预发布边界按原样比较，不把 rc.1 当成 rc.2', () => {
    const manifest = { name: 'x', engines: { dsh: '>=0.2.2-rc.2' } };
    const verdict = verdictOf(manifest, '0.2.2-rc.1');
    expect(verdict).toMatchObject({ verdict: 'incompatible' });
    if (verdict.verdict === 'incompatible') expect(verdict.requirements[0]?.range).toBe('>=0.2.2-rc.2');
  });

  it('有 engines 就只看 engines，peer 的区间不再参与', () => {
    const manifest = {
      name: 'x',
      engines: { dsh: '>=0.2.0' },
      peerDependencies: { '@deepseek-ai/dsh': '^0.9.0' },
    };
    expect(verdictOf(manifest, '0.2.2').verdict).toBe('compatible');
  });

  it('没有 engines：peer 只收 dsh 那几个、别的不算；但 peer 不能判兼容', () => {
    const manifest = {
      name: 'x',
      peerDependencies: {
        '@deepseek-ai/dsh': '>=0.2.0',
        '@deepseek-ai/dsh-web': '>=0.2.0',
        '@deepseek-ai/other': '^9.0.0',
      },
    };
    expect(dshRequirementsOf(manifest).map((item) => item.range)).toEqual(['>=0.2.0', '>=0.2.0']);
    expect(verdictOf(manifest, '0.2.2')).toMatchObject({ verdict: 'unknown', reason: 'peer-only' });
  });

  it('★ peer 钉的是那个包的版本，不是 dsh 的版本：精确钉旧 rc 也不判不兼容', () => {
    const manifest = {
      name: '@dsh-workbench/shared',
      peerDependencies: { '@deepseek-ai/dsh-client-ui-primitives': '0.2.2-rc.2' },
    };
    expect(verdictOf(manifest, '0.2.2-rc.5')).toMatchObject({ verdict: 'unknown', reason: 'peer-only' });
  });

  it('拿不到 dsh 版本 / 区间非法 / 没写要求 → 都是未知，不假装兼容', () => {
    const manifest = { name: 'x', engines: { dsh: '>=0.2.0' } };
    expect(verdictOf(manifest)).toMatchObject({ verdict: 'unknown', reason: 'missing-dsh-version' });
    expect(verdictOf(manifest, 'not-a-version')).toMatchObject({ verdict: 'unknown', reason: 'missing-dsh-version' });
    expect(verdictOf({ name: 'x', engines: { dsh: 'nonsense range' } }, '0.2.2')).toMatchObject({
      verdict: 'unknown',
      reason: 'malformed',
    });
    expect(verdictOf({ name: 'x' }, '0.2.2')).toMatchObject({ verdict: 'unknown', reason: 'no-requirement' });
  });
});

describe('dsh 自己的加载判据：peer 也参与', () => {
  it('没有 engines 时每个 dsh peer 都得满足，不满足的逐条报出来', () => {
    const requirements = dshRequirementsOf({
      name: 'x',
      peerDependencies: {
        '@deepseek-ai/dsh-client-ui-primitives': '^0.2.1-rc.2',
        '@deepseek-ai/dsh-settings': '>=0.3.0-rc.1',
        '@deepseek-ai/other': '^9.0.0',
      },
    });
    expect(dshUnsatisfiedOf({ requirements, dshVersion: '0.3.0-rc.1' })).toMatchObject([
      { range: '^0.2.1-rc.2' },
    ]);
    expect(dshUnsatisfiedOf({ requirements, dshVersion: '0.2.1-rc.2' })).toMatchObject([
      { range: '>=0.3.0-rc.1' },
    ]);
  });

  it('有 engines 就只认它，peer 不参与', () => {
    const requirements = dshRequirementsOf({
      name: 'x',
      engines: { dsh: '>=0.3.0-rc.1' },
      peerDependencies: { '@deepseek-ai/dsh': '^0.1.0' },
    });
    expect(dshUnsatisfiedOf({ requirements, dshVersion: '0.3.0-rc.1' })).toEqual([]);
    expect(dshUnsatisfiedOf({ requirements, dshVersion: '0.2.2' })).toMatchObject([
      { range: '>=0.3.0-rc.1' },
    ]);
  });

  it('预发布不吃宽松区间：^0.3.0 不收 0.3.0-rc.1', () => {
    const requirements = dshRequirementsOf({
      name: 'x',
      peerDependencies: { '@deepseek-ai/dsh': '^0.3.0' },
    });
    expect(dshUnsatisfiedOf({ requirements, dshVersion: '0.3.0-rc.1' })).toMatchObject([
      { range: '^0.3.0' },
    ]);
    expect(dshUnsatisfiedOf({ requirements, dshVersion: '0.3.1' })).toEqual([]);
  });

  it('★ 稳定区间收区间内的预发布 dsh 版本：与发布 / 自更新门同一条 runtime policy', () => {
    const manifest = { name: 'x', engines: { dsh: '>=0.2.0' } };
    const requirements = dshRequirementsOf(manifest);
    expect(verdictOf(manifest, '0.2.2-rc.5')).toMatchObject({ verdict: 'compatible' });
    expect(dshUnsatisfiedOf({ requirements, dshVersion: '0.2.2-rc.5' })).toEqual([]);
    expect(verdictOf(manifest, '0.1.9')).toMatchObject({ verdict: 'incompatible' });
    expect(dshUnsatisfiedOf({ requirements, dshVersion: '0.1.9' })).toMatchObject([{ range: '>=0.2.0' }]);
  });

  it('读不到 dsh 版本 → undefined（判不了，别说不兼容）', () => {
    const requirements = dshRequirementsOf({ name: 'x', peerDependencies: { '@deepseek-ai/dsh': '^0.2.0' } });
    expect(dshUnsatisfiedOf({ requirements })).toBeUndefined();
    expect(dshUnsatisfiedOf({ requirements, dshVersion: 'not-a-version' })).toBeUndefined();
  });

  it('区间非法按不满足算——dsh 就是拿它拦的', () => {
    const requirements = dshRequirementsOf({ name: 'x', engines: { dsh: 'nonsense range' } });
    expect(dshUnsatisfiedOf({ requirements, dshVersion: '0.3.0' })).toMatchObject([
      { range: 'nonsense range' },
    ]);
  });
});

describe('dsh 版本只读宿主给的安装锚点', () => {
  function anchorWith(body: unknown): string {
    const dir = mkdtempSync(join(ROOT, 'dsh-'));
    const file = join(dir, 'package.json');
    writeFileSync(file, `${JSON.stringify(body, null, 2)}\n`, 'utf8');
    return file;
  }

  it('★ 锚点就是运行中那份 dsh：版本与出处都取自它', () => {
    const anchor = anchorWith({ name: '@deepseek-ai/dsh', version: '0.3.0-rc.1' });
    expect(dshVersionFrom(anchor)).toEqual({ version: '0.3.0-rc.1', from: anchor });
    expect(dshVersionIn(anchor)).toBe('0.3.0-rc.1');
  });

  it('没有锚点 / 读不到 / 版本非法 → undefined，不去别处猜', () => {
    expect(dshVersionFrom(undefined)).toBeUndefined();
    expect(dshVersionFrom(null)).toBeUndefined();
    expect(dshVersionFrom('   ')).toBeUndefined();
    expect(dshVersionFrom(join(ROOT, 'missing', 'package.json'))).toBeUndefined();
    expect(dshVersionIn(anchorWith({ version: 'not-a-version' }))).toBeUndefined();
    expect(dshVersionIn(anchorWith({ version: 42 }))).toBeUndefined();
    expect(dshVersionIn(anchorWith({}))).toBeUndefined();
  });

  it('★ 从宿主现场取安装锚点：空串与缺这一项都当没有', () => {
    const from = (anchor: unknown) =>
      ({ get: () => ({ installAnchor: anchor }) }) as unknown as DshHostContext;

    expect(dshInstallAnchorOf(from('  /x/dsh/package.json  '))).toBe('/x/dsh/package.json');
    expect(dshInstallAnchorOf(from('   '))).toBeNull();
    expect(dshInstallAnchorOf(from(undefined))).toBeNull();
    expect(dshInstallAnchorOf({ get: () => undefined } as unknown as DshHostContext)).toBeNull();
  });
});

describe('dsh 要求的展示键', () => {
  it('engines 固定 engines.dsh；peer 用 peer 包名；其它退回 pkg', () => {
    expect(dshRequirementKeyOf({ pkg: '@x/a', range: '>=1', source: 'engines' })).toBe('engines.dsh');
    expect(
      dshRequirementKeyOf({ pkg: '@x/a', range: '>=1', source: 'peer', peer: '@deepseek-ai/dsh-client-ui-primitives' }),
    ).toBe('@deepseek-ai/dsh-client-ui-primitives');
    expect(dshRequirementKeyOf({ pkg: '@x/a', range: '>=1', source: 'peer' })).toBe('@x/a');
  });

  it('list → record 同一个键规则', () => {
    expect(
      dshRequirementRecordOf([
        { pkg: '@x/a', range: '>=1', source: 'engines' },
        { pkg: '@x/a', range: '>=2', source: 'peer', peer: '@deepseek-ai/dsh' },
      ]),
    ).toEqual({ 'engines.dsh': '>=1', '@deepseek-ai/dsh': '>=2' });
  });
});
