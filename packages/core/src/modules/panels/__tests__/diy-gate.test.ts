import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DIY_GATE_TOOL } from '../unit';
import { GATE_TIMEOUT_MS, gateStateOf } from '../model/diy/diy-gate';
import { createWorkbenchState } from '../model/runtime-state';
import { createDiyRig } from './diy-harness';

const rig = createDiyRig();

const CONTRACT = JSON.stringify({ contract: 1, gate: true, argvOnly: true, verifyFirst: true });

function withBin(): void {
  const bin = path.join(rig.WORKSHOP(), 'node_modules', '.bin');
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(path.join(bin, 'dsh-wb-module'), '');
}

describe('workbench_diy_gate · 发布前门禁', () => {
  it('门禁有独立超时，比一次构建长', () => {
    expect(GATE_TIMEOUT_MS).toBeGreaterThan(10 * 60 * 1000);
  });

  it('调 release --gate，过了就只说预检通过', async () => {
    const dir = rig.scaffold('demo');
    withBin();
    const { tool, commands } = rig.harness({
      probe: [{ stdout: CONTRACT }, { stdout: '全部通过' }],
    });

    const out = (await tool(DIY_GATE_TOOL).execute({ unit: 'demo' }, rig.diyExec())) as {
      unit: string;
      passed: boolean;
      text: string;
    };

    expect(commands.some((one) => one.includes('release') && one.includes('--gate'))).toBe(true);
    expect(out.unit).toBe('demo');
    expect(out.passed).toBe(true);
    expect(out.text).toContain('自动检查六项都过了');
    expect(out.text).not.toContain('已发布');
    expect(fs.existsSync(path.join(dir, 'dist', 'host.js'))).toBe(false);
  });

  it('旧工具链不认识 release --contract 就先拒绝，并给升级命令', async () => {
    rig.scaffold('demo');
    withBin();
    const { tool, commands } = rig.harness({ probe: [{ exitCode: 2, stderr: 'unknown option' }] });

    await expect(tool(DIY_GATE_TOOL).execute({ unit: 'demo' }, rig.diyExec())).rejects.toThrow(/升级工具链/);
    expect(commands.some((one) => one.includes('release --gate'))).toBe(false);
  });

  it('★ 工具链在自动检查之后变了：状态读回说 stale（不再是死分支）', async () => {
    const dir = rig.scaffold('demo');
    withBin();
    const bin = path.join(rig.WORKSHOP(), 'node_modules', '.bin', 'dsh-wb-module');
    const diyState = createWorkbenchState();
    const { tool } = rig.harness({
      diyState,
      probe: [{ stdout: CONTRACT }, { stdout: '全部通过' }],
    });

    await tool(DIY_GATE_TOOL).execute({ unit: 'demo' }, rig.diyExec());

    const scope = { workspace: rig.WORKSHOP(), unit: 'demo', name: '@dsh-workbench/module-demo', dir };
    expect(gateStateOf(diyState.gates, scope, Date.now()).state).toBe('fresh');
    fs.writeFileSync(bin, 'changed-toolchain-binary');
    const after = gateStateOf(diyState.gates, scope, Date.now());
    expect(after.state).toBe('stale');
    expect(after.state === 'stale' ? after.problem : '').toContain('工具链');
  });

  it('门禁红就拒绝，回话说清退出码与尾巴', async () => {
    rig.scaffold('demo');
    withBin();
    const { tool } = rig.harness({
      probe: [{ stdout: CONTRACT }, { exitCode: 1, stderr: '✖ 门禁没通过：测试红' }],
    });

    await expect(tool(DIY_GATE_TOOL).execute({ unit: 'demo' }, rig.diyExec())).rejects.toThrow(/门禁没通过/);
  });
});
