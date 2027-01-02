import { describe, expect, it } from 'vitest';
import { adapterGatePackages, gateScannedPackages } from '../../../../scripts/lib/gate-packages.mjs';
import { gateSourceFace } from '../selfcheck/lib.mjs';

describe('门禁受检包名册与扫描面', () => {
  it('包名册从 packages/*/package.json 派生，只排除 docs 与已弃用占位包', () => {
    const names = gateScannedPackages();
    expect(names).toContain('core');
    expect(names).toContain('shared');
    expect(names).toContain('adapters-chrome-mcp');
    expect(names).not.toContain('docs');
    expect(names).not.toContain('adapter-profile');
    expect(adapterGatePackages()).toEqual(
      expect.arrayContaining(['adapter-runtime', 'adapter-supply', 'adapter-probe', 'adapters-default', 'adapters-chrome-mcp']),
    );
  });

  it('扫描面覆盖各包 src / scripts / bin 与根 scripts，且剔除测试文件', () => {
    const face = gateSourceFace();
    expect(face).toContain('packages/core/src/app/client.tsx');
    expect(face).toContain('packages/core/scripts/selfcheck/lib.mjs');
    expect(face.some((rel) => rel.startsWith('scripts/check-') && rel.endsWith('-wire.mjs'))).toBe(true);
    expect(face.some((rel) => rel.includes('/__tests__/') || rel.includes('.test.'))).toBe(false);
  });
});
