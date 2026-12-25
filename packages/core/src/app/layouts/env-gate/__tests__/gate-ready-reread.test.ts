import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const sourceOf = (relative: string): string =>
  readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');

describe('gate 就绪 → 补读 capability 并回到工作台', () => {
  it('★ 两条放行路径（就绪 / 用户跳过）都补探一次并回到工作台，销毁与失败放行不放行', () => {
    const gate = sourceOf('../boot-gate.ts');
    expect(gate.match(/options\.onReleased\?\.\(\)/gu)).toHaveLength(2);
    expect(gate).not.toContain('function close(): void {\n    if (closed) return;\n    closed = true;\n    cancelled = true;\n    if (timer !== undefined) clearTimeout(timer);\n    overlay.remove();\n    if (root !== null) root.inert = previousInert;\n    options.onReleased');
    const client = sourceOf('../../../client.tsx');
    expect(client).toContain('onReleased: () => releaseGate(ctx.layout)');
    const release = sourceOf('../gate-release-capability.ts');
    expect(release).toContain('bumpCapabilityEpoch()');
    expect(release).toContain('runCapabilityRead({ force: true, silent: true })');
    expect(release).toContain('scheduleCapabilityReprobe()');
    const gateRelease = sourceOf('../gate-release.ts');
    expect(gateRelease).toContain('releaseCapability()');
    expect(gateRelease).toContain('if (layout.panelInfo.getSnapshot().activePanelId !== null) layout.selectPanel(null);');
  });
});
