import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runVerify } from '../../../../scripts/verify.mjs';

const dirs = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function fixtureOf(options = {}) {
  const root = mkdtempSync(join(tmpdir(), 'verify-test-'));
  dirs.push(root);
  const repoDir = join(root, 'repo');
  const home = join(root, 'dsh');
  const webDir = join(home, 'profiles', 'web');
  const wbDir = join(home, 'profiles', 'workbench');
  mkdirSync(join(repoDir, 'packages', 'core', 'bin'), { recursive: true });
  writeFileSync(join(repoDir, 'packages', 'core', 'bin', 'dsh-workbench'), options.launcherText ?? '#!/usr/bin/env node\n');
  for (const dir of [webDir, wbDir, join(home, 'sessions'), join(home, 'storages'), join(home, 'attachments')]) {
    mkdirSync(dir, { recursive: true });
  }
  writeFileSync(join(home, 'sessions', 's1.jsonl'), '');
  writeFileSync(join(home, 'sessions', 's2.jsonl'), '');
  writeFileSync(join(webDir, 'package.json'), '{"name":"web"}\n');
  writeFileSync(join(webDir, 'cordis.patch.yml'), '- id: ui-sidebar\n  disabled: false\n');
  writeFileSync(join(wbDir, 'package.json'), '{"name":"workbench"}\n');
  writeFileSync(
    join(wbDir, 'cordis.patch.yml'),
    options.wbPatch ?? '- id: sandbox-policy\n  config:\n    workspaceRoot: /shared/writable\n',
  );
  for (const [name, patch] of Object.entries(options.profiles ?? {})) {
    const dir = join(home, 'profiles', name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'cordis.patch.yml'), patch);
  }
  const workbenchDump =
    options.workbenchDump ??
    [
      '- id: workbench',
      '  config:',
      '    patch: /home/u/.dsh/profiles/workbench/cordis.patch.yml',
      '- id: ui-sidebar',
      '  name: sidebar',
      '  disabled: true',
      '',
    ].join('\n');
  const exec = (command, args) => {
    if (command === 'dsh' && args[0] === 'web') {
      return {
        exitCode: 0,
        stdout: '- id: ui-sidebar\n  name: sidebar\n  disabled: false\n',
        stderr: '',
      };
    }
    if (command === 'dsh' && args[0] === 'workbench') return { exitCode: 0, stdout: workbenchDump, stderr: '' };
    if (command === 'pnpm') return { exitCode: options.selfcheckExit ?? 0, stdout: '', stderr: '' };
    return { exitCode: 1, stdout: '', stderr: '' };
  };
  const logs = [];
  return {
    repoDir,
    home,
    webDir,
    wbDir,
    baselinePath: join(root, 'baseline.sha256'),
    exec,
    logs,
    log: (line) => logs.push(line),
  };
}

function verifyOf(fixture, args = []) {
  return runVerify({
    args,
    env: { DSH_HOME: fixture.home },
    repoDir: fixture.repoDir,
    baselinePath: fixture.baselinePath,
    exec: fixture.exec,
    log: fixture.log,
  });
}

describe('verify.mjs', () => {
  it('--record 记基线后全部通过，web 清单被改后报红', () => {
    const fixture = fixtureOf();
    expect(verifyOf(fixture, ['--record'])).toEqual({ ok: true });
    expect(verifyOf(fixture).ok).toBe(true);
    expect(fixture.logs.join('\n')).toContain('全部通过。');
    expect(fixture.logs.join('\n')).toContain('2 个顶层条目');
    writeFileSync(join(fixture.webDir, 'package.json'), '{"name":"web","changed":true}\n');
    fixture.logs.length = 0;
    expect(verifyOf(fixture).ok).toBe(false);
    expect(fixture.logs.join('\n')).toContain('web profile 发生了变化');
    expect(fixture.logs.join('\n')).toContain('+ ');
  });

  it('工作台或别的 profile 残留隔离块、坏 patch 都会红', () => {
    const fixture = fixtureOf({
      wbPatch: [
        '- id: sandbox-policy',
        '  config:',
        '    workspaceRoot: /shared/writable',
        '- id: session-persistence-jsonl',
        '  config:',
        '    root: /custom/data',
        '',
      ].join('\n'),
      profiles: {
        desktop: '- id: storage-json\n  config:\n    root: /custom/storage\n',
        broken: '- id: [\n',
      },
    });
    expect(verifyOf(fixture).ok).toBe(false);
    const output = fixture.logs.join('\n');
    expect(output).toContain('session-persistence-jsonl 还在');
    expect(output).toContain('可写根（sandbox-policy）在位');
    expect(output).toContain("profile 'desktop' 的会话根被覆盖了（storage-json）");
    expect(output).toContain("profile 'broken' 的 cordis.patch.yml 无法解析");
    expect(output).toContain("profile 'workbench' 的会话根被覆盖了（session-persistence-jsonl）");
  });

  it('组合树缺行、左栏未禁用、启动器叠层、自检失败与缺可写根都报红', () => {
    const fixture = fixtureOf({
      workbenchDump: '- id: llm-deepseek\n  name: deepseek\n- id: ui-sidebar\n  name: sidebar\n  disabled: false\n',
      launcherText: '#!/usr/bin/env node\nconst patch = WEB_PATCH;\n',
      selfcheckExit: 1,
      wbPatch: '- id: ui-theme\n  name: theme\n',
    });
    expect(verifyOf(fixture).ok).toBe(false);
    const output = fixture.logs.join('\n');
    expect(output).toContain('接线自检有失败项');
    expect(output).toContain('工作台插件行不在组合树里');
    expect(output).toContain('ui-sidebar 未被禁用');
    expect(output).toContain('启动器又在叠 web 的 patch');
    expect(output).toContain('可写根那一行不在');
    expect(output).not.toContain('web profile 发生了变化');
  });
});
