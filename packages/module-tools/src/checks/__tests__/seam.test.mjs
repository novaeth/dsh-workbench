import { describe, expect, it } from 'vitest';
import { rawSeamProblemsOf, writesUseProblemsOf } from '../seam.mjs';

describe('seam 判据消费 AST 事实', () => {
  it('注释与字符串里的伪文本不算，真实用法按规则顺序带行号报出', () => {
    const text = [
      '// runShell ctx.get("shell") kind: "host" execa',
      'const decoy = "runShell ctx.get(\'shell\') kind: \'host\' execa";',
      'const a = runShell();',
      'ctx.get("seam");',
      'const w = { kind: "host" };',
      'import { x } from "node:child_process";',
      'const y = import("execa");',
    ].join('\n');
    const problems = rawSeamProblemsOf('@demo/probe', 'src/host.ts', text);
    expect(problems.map((one) => one.split(' —— ')[0])).toEqual([
      '@demo/probe: src/host.ts:3 用了原始 shell 的 runShell（导入或调用）',
      '@demo/probe: src/host.ts:4 从工作台服务里取了原始执行缝',
      '@demo/probe: src/host.ts:6 直接引了 child_process',
      '@demo/probe: src/host.ts:7 直接引了 execa（模块不得自行启动进程）',
      '@demo/probe: src/host.ts:5 请求了宿主写入域（模块只有 unit / workspace 两档）',
    ]);
  });

  it('import type 不算直接引用，require 算', () => {
    const typed = 'import type { ChildProcess } from "node:child_process";';
    expect(rawSeamProblemsOf('@demo/probe', 'src/host.ts', typed)).toEqual([]);
    const required = "const { execSync } = require('child_process');";
    expect(rawSeamProblemsOf('@demo/probe', 'src/host.ts', required).map((one) => one.split(' —— ')[0])).toEqual([
      '@demo/probe: src/host.ts:1 直接引了 child_process',
    ]);
  });

  it('写入域请求从属性事实来，注释与字符串不触发', () => {
    const text = [
      'const decoy = "scope: \'unit\' seam";',
      'deps.seam.run({ scope: "workspace" });',
      'export const value = 1;',
    ].join('\n');
    const problems = writesUseProblemsOf('@demo/probe', 'src/host.ts', text, new Set(['unit']));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('@demo/probe: src/host.ts:2 请求了 workspace 档');
  });
});
