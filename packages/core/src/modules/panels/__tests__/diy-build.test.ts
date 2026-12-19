import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DIY_BUILD_TOOL } from '../unit';
import { buildScopeOf } from '../model/diy/diy-build';
import { createDiyRig } from './diy-harness';

const rig = createDiyRig();

function builtAt(dir: string, at: Date): void {
  fs.mkdirSync(path.join(dir, 'dist'), { recursive: true });
  for (const file of [path.join(dir, 'dist', 'host.js'), path.join(dir, 'client.js')]) {
    fs.writeFileSync(file, 'built');
    fs.utimesSync(file, at, at);
  }
}

function outboxFile(): string {
  return path.join(rig.root(), 'workbench', 'diy', 'outbox', 'demo.json');
}

function withBin(): void {
  const bin = path.join(rig.WORKSHOP(), 'node_modules', '.bin');
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(path.join(bin, 'dsh-wb-module'), '');
}

describe('workbench_diy_build · 构建与投放', () => {
  it('跑 build 不带推送，投放由宿主侧写进 outbox', async () => {
    const dir = rig.scaffold('demo');
    builtAt(dir, new Date('2026-01-02T03:04:05.000Z'));
    withBin();
    const { tool, commands } = rig.harness({ probe: [{ stdout: 'demo：client.js 已更新' }] });

    const out = (await tool(DIY_BUILD_TOOL).execute({ unit: 'demo' }, rig.diyExec())) as {
      files: Array<{ path: string; mtimeMs: number }>;
      pushed: string;
      text: string;
    };

    expect(commands.some((one) => one.includes('build') && one.includes('--no-push'))).toBe(true);
    expect(out.files.map((one) => one.path)).toEqual(['dist/host.js', 'client.js']);
    const pushed = JSON.parse(fs.readFileSync(outboxFile(), 'utf8')) as Record<string, unknown>;
    expect(pushed['unit']).toBe('demo');
    expect(String(pushed['dir']).replaceAll('\\', '/')).toBe(dir.replaceAll('\\', '/'));
    expect((pushed['files'] as Array<{ path: string }>).map((one) => one.path)).toEqual(['dist/host.js', 'client.js']);
    expect(out.text).toContain('已构建');
  });

  it('构建失败就不投放，回话说清退出码与尾巴', async () => {
    const dir = rig.scaffold('demo');
    builtAt(dir, new Date());
    withBin();
    const { tool } = rig.harness({ probe: [{ exitCode: 2, stderr: '找不到入口' }] });

    await expect(tool(DIY_BUILD_TOOL).execute({ unit: 'demo' }, rig.diyExec())).rejects.toThrow(/构建未完成/);
    expect(fs.existsSync(outboxFile())).toBe(false);
  });

  it('没有产出也不投放：空构建不算成功', async () => {
    rig.scaffold('demo');
    withBin();
    const { tool } = rig.harness({ probe: [{ stdout: '什么也没写' }] });

    await expect(tool(DIY_BUILD_TOOL).execute({ unit: 'demo' }, rig.diyExec())).rejects.toThrow(/没有产物/);
    expect(fs.existsSync(outboxFile())).toBe(false);
  });

  it('模块标识不在工作区就当场拒绝，不去跑构建', async () => {
    rig.scaffold('demo');
    const { tool, commands } = rig.harness({ probe: [{}] });

    await expect(tool(DIY_BUILD_TOOL).execute({ unit: 'nope' }, rig.diyExec())).rejects.toThrow(/nope/);
    expect(commands).toEqual([]);
  });
});

describe('buildScopeOf · 写入域', () => {
  it('工作区里、带会话：按会话工作区写', () => {
    const root = rig.WORKSHOP();
    const dir = rig.scaffold('demo');
    const session = { id: 's1' };

    expect(buildScopeOf({ root, dir, session })).toEqual({
      intent: { kind: 'workspace' },
      session,
    });
  });

  it('工作区外的模块：写入域收窄到模块目录，不碰会话工作区', () => {
    const dir = path.join(rig.root(), 'elsewhere', 'module-demo');

    const scope = buildScopeOf({ root: rig.WORKSHOP(), dir, session: { id: 's1' } });

    expect(scope.intent).toEqual({
      kind: 'paths',
      paths: [path.join(dir, 'dist', 'host.js'), path.join(dir, 'client.js')],
    });
    expect(scope.session).toBeUndefined();
  });
});
