import { describe, expect, it } from 'vitest';
import {
  argsOf,
  bareShellFindings,
  bareShellProblems,
  diyPosixFindings,
  diyPosixProblems,
  electronFactFindings,
  electronFactProblems,
  envPrefixFindings,
  envPrefixProblems,
  homeReadFindings,
  hostOsFindings,
  hostOsProblems,
  linkTypeFindings,
  linkTypeProblems,
  pathRefs,
  pathSplitFindings,
  pathSplitProblems,
  pathWriteFindings,
  pathWriteProblems,
  planPosixFindings,
  planPosixProblems,
  readsHomeEnv,
  shellInvocationFindings,
  shellInvocationProblems,
  symlinkCalls,
} from '../selfcheck/platform-scan-rules.mjs';

describe('argsOf', () => {
  it('按顶层逗号拆参数并保留嵌套括号', () => {
    const parsed = argsOf("call(a, join(b, c), { x: [1, 2] })", 4);
    expect(parsed.args).toEqual(['a', 'join(b, c)', '{ x: [1, 2] }']);
    expect(parsed.end).toBe(34);
  });

  it('引号里的逗号与括号不算分隔', () => {
    expect(argsOf(`call('a,b', "c)d", \`e,f\`)`, 4).args).toEqual([`'a,b'`, '"c)d"', '`e,f`']);
    expect(argsOf("call('a\\',b', c)", 4).args).toEqual(["'a\\',b'", 'c']);
  });

  it('尾逗号、纯空白参数与未闭合调用', () => {
    expect(argsOf('call(\n  a,\n  b,\n)', 4).args).toEqual(['a', 'b']);
    expect(argsOf('call( , a, )', 4).args).toEqual(['a']);
    expect(argsOf('call(a, b', 4).args).toEqual(['a', 'b']);
  });
});

describe('symlinkCalls', () => {
  it('识别不同写法的调用点与参数个数', () => {
    expect(symlinkCalls('symlinkSync(target, link)')[0]).toMatchObject({ line: 1, args: 2 });
    expect(symlinkCalls("symlinkSync(a, join(b, c), 'junction')")[0]).toMatchObject({ args: 3 });
    expect(symlinkCalls("symlinkSync(\n  a,\n  b,\n  'junction',\n)")[0]).toMatchObject({ line: 1, args: 3 });
    expect(symlinkCalls("fs['symlinkSync'](a, at)")[0]).toMatchObject({ args: 2 });
    expect(symlinkCalls('fs.symlinkSync?.(a, at)')[0]).toMatchObject({ args: 2 });
    expect(symlinkCalls('await fs.promises.symlink(a, at)')[0]).toMatchObject({ args: 2 });
  });

  it('记录调用所在行', () => {
    expect(symlinkCalls("const x = 1;\nawait fs.promises.symlink(a, at);")[0]).toMatchObject({ line: 2, args: 2 });
  });
});

describe('linkTypeProblems', () => {
  it('缺少类型或类型不是 junction / dirLinkTypeOf', () => {
    expect(linkTypeProblems('a.ts', 'symlinkSync(target, link)')).toEqual([
      "a.ts:1 建链接少了 type —— 目录链接要 'junction'（或直接走 fs-write 的 linkDir）",
    ]);
    expect(linkTypeProblems('a.ts', "symlinkSync(a, b, 'dir')")).toEqual([
      "a.ts:1 链接类型只许字面量 'junction' 或 dirLinkTypeOf(...) —— 平台分支只许住在 dirLinkTypeOf",
    ]);
    expect(linkTypeProblems('a.ts', "fs['symlinkSync'](a, at)")).toHaveLength(1);
    expect(linkTypeProblems('a.ts', 'fs.symlinkSync?.(a, at)')).toContain(
      "a.ts:1 建链接少了 type —— 目录链接要 'junction'（或直接走 fs-write 的 linkDir）",
    );
    expect(linkTypeProblems('a.ts', 'await fs.promises.symlink(a, at)')).toHaveLength(1);
  });

  it('合法的显式类型与 dirLinkTypeOf 通过', () => {
    expect(linkTypeProblems('a.ts', "symlinkSync(a, join(b, c), 'junction')")).toEqual([]);
    expect(linkTypeProblems('a.ts', "symlinkSync(\n  a,\n  b,\n  'junction',\n)")).toEqual([]);
    expect(linkTypeProblems('a.ts', "symlinkSync(a, b, dirLinkTypeOf('win32'))")).toEqual([]);
  });

  it('别名导入、解构改名、存成变量与外部命令', () => {
    expect(linkTypeProblems('a.ts', 'const { symlinkSync: link } = fs;')).toEqual([
      'a.ts symlinkSync 被解构改名：判据看不见调用点',
    ]);
    expect(linkTypeProblems('a.ts', "import { symlinkSync as link } from 'node:fs';")).toEqual([
      'a.ts symlinkSync 被别名导入：判据看不见调用点',
    ]);
    expect(linkTypeProblems('a.ts', 'const link = fs.symlinkSync;')).toEqual([
      'a.ts symlinkSync 被存成变量：判据看不见调用点',
    ]);
    expect(linkTypeProblems('a.ts', "execFileSync('ln', ['-s', a, at]);")).toEqual([
      'a.ts 改用外部命令建链接（ln / mklink）：判据看不见链接类型，Windows 上也没有 ln',
    ]);
    expect(linkTypeProblems('a.ts', "execFileSync('cmd', ['/c', 'mklink', '/J', at, a]);")).toEqual([]);
  });

  it('findings 跳过白名单文件', () => {
    const entries = [
      { rel: 'skip.ts', source: 'symlinkSync(a, b)' },
      { rel: 'hit.ts', source: 'symlinkSync(a, b)' },
    ];
    expect(linkTypeFindings(entries, new Set(['skip.ts']))).toEqual([
      "hit.ts:1 建链接少了 type —— 目录链接要 'junction'（或直接走 fs-write 的 linkDir）",
    ]);
  });
});

describe('pathRefs 与 pathSplitProblems', () => {
  it('PATH 引用大小写与嵌套键', () => {
    expect(pathRefs("const parts = (env.PATH ?? '').split(':');")).toHaveLength(1);
    expect(pathRefs("process.env['Path']").map((one) => one.line)).toEqual([1]);
    expect(pathRefs('process.env.PATHEXT')).toEqual([]);
    expect(pathRefs('process.env.Path')).toHaveLength(1);
  });

  it('只接受 delimiter 形式，拒绝字面分隔符', () => {
    const cases = [
      ["const parts = (env.PATH ?? '').split(':');", 1],
      ["const parts = (process.env.PATH ?? '').split(delimiter);", 0],
      ["const parts = (process.env.PATH ?? '')\n  .split(':');", 1],
      ["const parts = (process.env['Path'] ?? '').split(';');", 1],
      ["const parts = process.env.PATHEXT.split(';');", 0],
      ["const parts = process.env.Path.split(';');", 1],
      ['const parts = env.path.split(\':\');', 0],
      ["const parts = process.env.PATH.split(path.delimiter);", 0],
      [`const parts = process.env.PATH ?? '';\n${'x'.repeat(130)}\n.split(':');`, 0],
    ];
    for (const [source, want] of cases) {
      expect(pathSplitProblems(source)).toHaveLength(want);
    }
  });

  it('记录行号与实参并跳过白名单', () => {
    expect(pathSplitProblems("const a = 1;\nconst parts = (process.env.PATH ?? '').split(':');")).toEqual([
      { line: 2, arg: "':'" },
    ]);
    const entries = [
      { rel: 'skip.ts', source: "(process.env.PATH ?? '').split(':')" },
      { rel: 'hit.ts', source: "(process.env.PATH ?? '').split(':')" },
    ];
    expect(pathSplitFindings(entries, new Set(['skip.ts']))).toEqual([
      "hit.ts:1 PATH 不是按 node:path 的 delimiter 切（split 的实参是 ':'）",
    ]);
  });
});

describe('pathWriteProblems', () => {
  it('识别直接赋值与复合赋值边界', () => {
    const cases = [
      ['env.PATH = pathWithBinsOf(env.PATH, [dir]);', 1],
      ["env['PATH'] = value;", 1],
      ['env[pathKeyOf(env)] = value;', 0],
      ["const current = env.PATH ?? '';", 0],
      ['if (env.PATH === value) {}', 0],
      ['const a = 1;\nenv["PATH"] = value;', 1],
    ];
    for (const [source, want] of cases) {
      expect(pathWriteProblems(source)).toHaveLength(want);
    }
    expect(pathWriteProblems('const a = 1;\nenv.PATH = value;')).toEqual([
      { line: 2, text: '.PATH =' },
    ]);
  });

  it('findings 跳过白名单并输出命中片段', () => {
    const entries = [
      { rel: 'skip.ts', source: 'env.PATH = value;' },
      { rel: 'hit.ts', source: 'env.PATH = value;' },
    ];
    expect(pathWriteFindings(entries, new Set(['skip.ts']))).toEqual([
      'hit.ts:1 直接写 .PATH =（改走 pathKeyOf）',
    ]);
  });
});

describe('electronFactProblems 与 hostOsProblems', () => {
  it('识别 Electron 与宿主 OS 原始事实', () => {
    expect(electronFactProblems('const v = versions.electron;\nconst d = dshDesktop;')).toEqual([
      'const v = versions.electron;',
      'const d = dshDesktop;',
    ]);
    expect(electronFactProblems('const v = platform;')).toEqual([]);
    expect(hostOsProblems('if (process.platform === "win32") {}\nconst os = hostOs;')).toEqual([
      'if (process.platform === "win32") {}',
      'const os = hostOs;',
    ]);
    expect(hostOsProblems('const os = platformOf();')).toEqual([]);
  });

  it('findings 跳过白名单文件', () => {
    const electronEntries = [
      { rel: 'skip.ts', source: 'versions.electron' },
      { rel: 'hit.ts', source: 'versions.electron' },
    ];
    expect(electronFactFindings(electronEntries, new Set(['skip.ts']))).toEqual(['hit.ts: versions.electron']);
    const osEntries = [
      { rel: 'skip.ts', source: 'process.platform' },
      { rel: 'hit.ts', source: 'process.platform' },
    ];
    expect(hostOsFindings(osEntries, new Set(['skip.ts']))).toEqual(['hit.ts: process.platform']);
    expect(hostOsFindings([{ rel: 'a.ts', source: 'process.platform' }])).toEqual(['a.ts: process.platform']);
  });
});

describe('readsHomeEnv', () => {
  it('认 HOME 读取并按白名单跳过', () => {
    expect(readsHomeEnv("const home = process.env.HOME ?? '';")).toBe(true);
    expect(readsHomeEnv('const home = homedir();')).toBe(false);
    const entries = [
      { rel: 'skip.ts', source: 'process.env.HOME' },
      { rel: 'hit.ts', source: 'process.env.HOME' },
    ];
    expect(homeReadFindings(entries, new Set(['skip.ts']))).toEqual(['hit.ts']);
  });
});

describe('envPrefixProblems', () => {
  it('识别手拼 env 的三种写法', () => {
    expect(envPrefixProblems("quoteShellArgFor('env', 'FOO=1')")).toEqual(["quoteShellArgFor('env', 'FOO=1')"]);
    expect(envPrefixProblems("const cmd = 'env FOO=bar node';")).toEqual(["const cmd = 'env FOO=bar node';"]);
    expect(envPrefixProblems('$env:ELECTRON_RUN_AS_NODE')).toEqual(['$env:ELECTRON_RUN_AS_NODE']);
    expect(envPrefixProblems('const env = { FOO: 1 };')).toEqual([]);
    expect(envPrefixProblems("quoteShellArg('node', ['x'])")).toEqual([]);
  });

  it('findings 跳过白名单 Map 的键', () => {
    const entries = [
      { rel: 'skip.ts', source: '$env:FOO' },
      { rel: 'hit.ts', source: '$env:FOO' },
    ];
    expect(envPrefixFindings(entries, new Map([['skip.ts', 'why']]))).toEqual(['hit.ts: $env:FOO']);
  });
});

describe('shellInvocationProblems', () => {
  it('识别渲染层专属的启动参数写法', () => {
    expect(shellInvocationProblems("spawn('pwsh', ['-NoProfile'])")).toHaveLength(1);
    expect(shellInvocationProblems("spawn('pwsh', ['-NonInteractive'])")).toHaveLength(1);
    expect(shellInvocationProblems("spawn('bash', { args: ['-c', script] })")).toEqual([]);
    expect(shellInvocationProblems("spawn('bash', ['-c', script], args, cb)")).toHaveLength(0);
    expect(shellInvocationProblems("const opts = { 'bash', args: ['-c', script] };")).toEqual([
      "const opts = { 'bash', args: ['-c', script] };",
    ]);
  });

  it('findings 跳过白名单文件', () => {
    const entries = [
      { rel: 'own.ts', source: '-NoProfile' },
      { rel: 'hit.ts', source: '-NoProfile' },
    ];
    expect(shellInvocationFindings(entries, new Set(['own.ts']))).toEqual(['hit.ts: -NoProfile']);
  });
});

describe('diyPosixProblems', () => {
  it('识别 POSIX-only 壳命令并按文件汇总', () => {
    const source = 'pkill node\nkill -0 $pid\nwc -l\ntail -n 1\ngrep -m 1\ntr -d x\n> /dev/null';
    expect(diyPosixProblems(source)).toHaveLength(7);
    expect(diyPosixProblems('use node:fs and argv')).toEqual([]);
    const entries = [{ rel: 'packages/core/src/a/diy-one.ts', source: 'pkill node' }];
    expect(diyPosixFindings(entries)).toEqual(['packages/core/src/a/diy-one.ts 命中 /\\bpkill\\b/']);
  });
});

describe('planPosixProblems', () => {
  it('识别禁用编排与裸环境变量前缀', () => {
    const source = [
      'rm -rf dist',
      'mkdir -p out',
      'ln -s a b',
      'cp -R a b',
      'run || true',
      'FOO=$' + '{bar}',
      'env: FOO=$' + '{bar}',
      'run: plugin',
      'FOO: $' + '{bar}',
    ].join('\n');
    expect(planPosixProblems(source)).toEqual([
      { line: 1, hit: '命中 /rm -rf/' },
      { line: 2, hit: '命中 /mkdir -p/' },
      { line: 3, hit: '命中 /ln -s/' },
      { line: 4, hit: '命中 /cp -R/' },
      { line: 5, hit: '命中 /\\|\\| true/' },
      { line: 6, hit: '命中裸环境变量前缀' },
    ]);
  });

  it('findings 跳过白名单并统计扫描文件数', () => {
    const entries = [
      { rel: 'skip.ts', source: 'rm -rf dist' },
      { rel: 'hit.ts', source: 'rm -rf dist' },
      { rel: 'clean.ts', source: 'run: plugin' },
    ];
    expect(planPosixFindings(entries, new Map([['skip.ts', 'why']]))).toEqual({
      scanned: 2,
      hits: ['hit.ts:1 命中 /rm -rf/'],
    });
  });
});

describe('bareShellProblems', () => {
  it('识别写死 bash / sh 的探针调用', () => {
    expect(bareShellProblems("execFileSync('bash', [script])")).toEqual([
      { line: 1, text: "execFileSync('bash', [script])" },
    ]);
    expect(bareShellProblems("spawn('/bin/sh', ['-c', script])")).toHaveLength(1);
    expect(bareShellProblems("execFileSync('node', [script])")).toEqual([]);
    expect(bareShellProblems("const a = 1;\nspawn('zsh', args);")).toEqual([{ line: 2, text: "spawn('zsh', args);" }]);
  });

  it('findings 跳过白名单文件', () => {
    const entries = [
      { rel: 'own.ts', source: "execFileSync('bash', [script])" },
      { rel: 'hit.ts', source: "execFileSync('bash', [script])" },
    ];
    expect(bareShellFindings(entries, new Set(['own.ts']))).toEqual([
      "hit.ts:1 execFileSync('bash', [script])",
    ]);
  });
});
