import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { releaseRun } from '../../../../scripts/release-run.mjs';

const roots = [];

function fixture(packages = ['@t/a']) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-release-run-'));
  roots.push(root);
  fs.writeFileSync(path.join(root, 'package.json'), `${JSON.stringify({ name: 'wb', version: '0.1.0', private: true }, null, 2)}\n`);
  for (const [index, pkg] of packages.entries()) {
    const dir = path.join(root, 'packages', index === 0 ? 'a' : `p${String(index)}`);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'package.json'), `${JSON.stringify({ name: pkg, version: '0.1.0', publishConfig: { registry: 'https://registry.npmjs.org/' } }, null, 2)}\n`);
  }
  return root;
}

function envOf(root, over = {}) {
  const calls = [];
  const outputs = [];
  const vars = new Map();
  const prompts = [...(over.prompts ?? [])];
  const fetchImpl = over.fetch ?? (async () => ({ ok: true, status: 404, json: async () => ({}) }));
  const env = {
    rootDir: root,
    out: (text) => outputs.push({ kind: 'out', text }),
    err: (text) => outputs.push({ kind: 'err', text }),
    prompt: async (question) => {
      prompts.push(question);
      return (over.promptResults ?? []).shift() ?? {};
    },
    fetch: (url, init) => fetchImpl(url, init),
    sleep: async () => {},
    now: () => '2026-12-31T00:00:00.000Z',
    stdinIsTTY: false,
    getVar: (name) => vars.get(name) ?? '',
    setVar: (name, value) => vars.set(name, value),
    unsetVar: (name) => vars.delete(name),
    run: (command, args, opts) => {
      calls.push({ command, args, cwd: opts.cwd });
      if (over.run !== undefined) {
        const custom = over.run({ command, args, opts, calls });
        if (custom !== undefined) return custom;
      }
      if (command === 'npm' && args[0] === 'whoami') return { status: 0, output: 'tester\n' };
      if (command === 'git' && args[0] === 'show') return { status: 0, output: '{"version":"0.1.0"}' };
      return { status: 0, output: '' };
    },
    ...(over.env ?? {}),
  };
  return { env, calls, outputs, vars, prompts };
}

function commandsOf(calls) {
  return calls.map((one) => `${one.command} ${one.args.join(' ')}`);
}

function versionOf(root, rel = 'package.json') {
  return JSON.parse(fs.readFileSync(path.join(root, rel), 'utf-8')).version;
}

const publishMarker = (target) => ({
  versions: { [target]: { dist: { tarball: `https://registry.example/${target}.tgz` } } },
});

afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

describe('releaseRun：发布序列进 module，环境走 adapter', () => {
  it('import 不执行任何东西；dry-run 走完彩排后把版本号回滚，一次真发都没跑', async () => {
    const root = fixture();
    const { env, calls, outputs } = envOf(root);
    expect(calls).toEqual([]);

    const result = await releaseRun({
      options: { target: '0.2.0', yes: true, dryRun: true, skipGate: true },
      env,
    });

    expect(result).toEqual({ ok: true, exitCode: 0 });
    expect(commandsOf(calls).some((line) => line.includes('-r publish') && line.includes('--dry-run'))).toBe(true);
    expect(commandsOf(calls).some((line) => line.includes('-r publish') && !line.includes('--dry-run'))).toBe(false);
    expect(versionOf(root)).toBe('0.1.0');
    expect(versionOf(root, 'packages/a/package.json')).toBe('0.1.0');
    expect(outputs.some((one) => one.text.includes('彩排结束'))).toBe(true);
  });

  it('构建失败：阶段停在 build，不进 registry 探测，版本号回滚且不写现场文件', async () => {
    const root = fixture();
    const { env, calls } = envOf(root, {
      run: ({ command, args }) =>
        command === 'pnpm' && args[0] === 'run' && args[1] === 'build' ? { status: 1, output: 'build boom' } : undefined,
    });

    const result = await releaseRun({
      options: { target: '0.2.0-beta.1', yes: true, skipGate: true },
      env,
    });

    expect(result.ok).toBe(false);
    expect(result.exitCode).toBe(1);
    expect(result.outcome.kind).toBe('rollback');
    expect(commandsOf(calls).some((line) => line.includes('-r publish'))).toBe(false);
    expect(versionOf(root)).toBe('0.1.0');
    expect(versionOf(root, 'packages/a/package.json')).toBe('0.1.0');
    expect(fs.existsSync(path.join(root, '.release-state.json'))).toBe(false);
  });

  it('彩排失败：还在发布前，回滚版本号', async () => {
    const root = fixture();
    const { env, calls } = envOf(root, {
      run: ({ command, args }) =>
        command === 'pnpm' && args.includes('publish') && args.includes('--dry-run') ? { status: 1, output: 'rehearse boom' } : undefined,
    });

    const result = await releaseRun({
      options: { target: '0.2.0-beta.1', yes: true, skipGate: true, skipBuild: true },
      env,
    });

    expect(result.ok).toBe(false);
    expect(result.outcome.kind).toBe('rollback');
    expect(commandsOf(calls).some((line) => line.includes('-r publish') && !line.includes('--dry-run'))).toBe(false);
    expect(versionOf(root)).toBe('0.1.0');
  });

  it('发布后一半进了 registry：写续跑现场，本地版本号保持目标版', async () => {
    const root = fixture(['@t/a', '@t/b']);
    const target = '0.2.0-beta.1';
    let published = false;
    const fetchImpl = async (url, init) => {
      if (init?.method === 'HEAD') return { ok: true, status: 200 };
      if (!url.includes('@t%2Fa')) return { ok: true, status: 404, json: async () => ({}) };
      return { ok: true, status: 200, json: async () => (published ? publishMarker(target) : {}) };
    };
    const { env, calls } = envOf(root, {
      fetch: fetchImpl,
      run: ({ command, args }) => {
        if (command === 'pnpm' && args.includes('publish') && !args.includes('--dry-run')) {
          published = true;
          return { status: 1, output: 'publish interrupted' };
        }
        return undefined;
      },
    });

    const result = await releaseRun({
      options: { target, yes: true, skipGate: true, skipBuild: true, skipRehearsal: true },
      env,
    });

    expect(result.ok).toBe(false);
    expect(result.outcome.kind).toBe('partial');
    expect(result.outcome.published).toEqual(['@t/a']);
    expect(result.outcome.pending).toEqual(['@t/b']);
    expect(versionOf(root)).toBe(target);
    const state = JSON.parse(fs.readFileSync(path.join(root, '.release-state.json'), 'utf-8'));
    expect(state.published).toEqual(['@t/a']);
    expect(state.remaining).toEqual(['@t/b']);
    expect(commandsOf(calls).filter((line) => line.includes('-r publish') && !line.includes('--dry-run')).length).toBe(3);
  });

  it('包都发完了、文档部署失败：落成 finish-only，提示走 resume', async () => {
    const root = fixture();
    const target = '0.2.0';
    let published = false;
    const fetchImpl = async (url, init) => {
      if (init?.method === 'HEAD') return { ok: true, status: 200 };
      return { ok: true, status: 200, json: async () => (published ? publishMarker(target) : {}) };
    };
    const { env, outputs } = envOf(root, {
      fetch: fetchImpl,
      run: ({ command, args }) => {
        if (command === 'pnpm' && args.includes('publish') && !args.includes('--dry-run')) {
          published = true;
          return { status: 0, output: '' };
        }
        if (command === 'pnpm' && args[0] === 'run' && args[1] === 'deploy:docs') return { status: 1, output: '' };
        return undefined;
      },
    });

    const result = await releaseRun({
      options: { target, yes: true, skipGate: true, skipBuild: true, skipRehearsal: true },
      env,
    });

    expect(result.ok).toBe(false);
    expect(result.outcome.kind).toBe('finish-only');
    expect(versionOf(root)).toBe(target);
    expect(fs.existsSync(path.join(root, '.release-state.json'))).toBe(true);
    expect(outputs.some((one) => one.text.includes('只重试文档部署与 git 收尾'))).toBe(true);
  });

  it('resume：读状态文件跳过已发布的包，走完文档与 git 收尾并清掉现场', async () => {
    const root = fixture();
    const target = '0.2.0-beta.1';
    fs.writeFileSync(
      path.join(root, '.release-state.json'),
      JSON.stringify({ fromVersion: '0.1.0', targetVersion: target, published: ['@t/a'], remaining: [], reason: 'docs failed' }),
    );
    const fetchImpl = async (url, init) => {
      if (init?.method === 'HEAD') return { ok: true, status: 200 };
      return { ok: true, status: 200, json: async () => publishMarker(target) };
    };
    const { env, calls } = envOf(root, { fetch: fetchImpl });

    const result = await releaseRun({
      options: { resume: true, yes: true, skipGate: true, skipBuild: true, skipRehearsal: true },
      env,
    });

    expect(result).toEqual({ ok: true, exitCode: 0 });
    expect(fs.existsSync(path.join(root, '.release-state.json'))).toBe(false);
    expect(versionOf(root)).toBe(target);
    expect(commandsOf(calls).some((line) => line.includes('-r publish') && !line.includes('--dry-run'))).toBe(false);
    expect(commandsOf(calls)).toEqual(
      expect.arrayContaining([
        expect.stringContaining('git add -A'),
        expect.stringContaining(`git commit -m chore: 发布版本 v${target}`),
        expect.stringContaining(`git tag v${target}`),
        expect.stringContaining('git push'),
        expect.stringContaining(`git push origin v${target}`),
      ]),
    );
  });

  it('检测到未完成现场且没带 --resume：先问，拒绝就不动任何文件', async () => {
    const root = fixture();
    const statePath = path.join(root, '.release-state.json');
    fs.writeFileSync(statePath, JSON.stringify({ fromVersion: '0.1.0', targetVersion: '0.2.0-beta.1', published: [], remaining: ['@t/a'] }));
    const { env, calls, prompts } = envOf(root, { promptResults: [{ resume: false }] });

    const result = await releaseRun({ options: { target: '0.3.0', yes: true, skipGate: true }, env });

    expect(result).toEqual({ ok: true, exitCode: 0, cancelled: true });
    expect(calls).toEqual([]);
    expect(prompts[0].message).toContain('检测到未完成的发布');
    expect(fs.existsSync(statePath)).toBe(true);
  });
});
