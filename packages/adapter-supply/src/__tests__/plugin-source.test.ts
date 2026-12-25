import path from 'node:path';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PluginPlanStep } from '@dsh-workbench/shared';
import { planLineOf, planStepText } from '@dsh-workbench/shared/host';
import { resolvePluginSource } from '../plugin-source.js';

const DSH_HOME = "/tmp/dshhome";
const ROOT = path.join(DSH_HOME, 'workbench', 'opencli');
const at = (...parts: string[]): string => path.join(ROOT, ...parts);
const REGISTRY = "https://npm.example.com/team/repo";
const ENV = "DSH_WB_TEST_REGISTRY";
const PREFIX = at('plugins-npm');
const PEER_DIR = at('plugins-npm', 'node_modules', '@jackwener', 'opencli');
const PEER_PARENT = at('plugins-npm', 'node_modules', '@jackwener');
const PEER_TARGET = at('toolchain', 'node_modules', '@jackwener', 'opencli');
const INSTALLED_DIR = at('plugins-npm', 'node_modules', 'opencli-plugin-demo');

const POSIX_ONLY = ['rm -rf', 'mkdir -p', 'ln -s', 'cp -R', '|| true'];
const BARE_ENV_PREFIX = /(?<!\$env:)NPM_CONFIG_REGISTRY=/;

function runLineOf(step: PluginPlanStep | undefined): string {
  if (step?.kind !== 'run') throw new Error('这一步该是命令步');
  return step.line;
}

function kindOf(step: PluginPlanStep | undefined): string {
  return step?.kind ?? '';
}

afterEach(() => {
  vi.unstubAllEnvs();
  for (const root of tempRoots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const tempRoots: string[] = [];

function tempHome(recordStore: string | undefined): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'wb-plugin-'));
  tempRoots.push(dir);
  if (recordStore !== undefined) {
    const file = path.join(dir, 'workbench', 'opencli', 'plugins-npm', 'node_modules', '.modules.yaml');
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, `storeDir: ${recordStore}\n`, 'utf8');
  }
  return dir;
}

function npmAt(dshHome: string): string {
  vi.stubEnv('DSH_HOME', dshHome);
  vi.stubEnv(ENV, REGISTRY);
  const resolved = resolvePluginSource(
    { kind: 'npm', package: 'opencli-plugin-demo', registryEnv: ENV },
    process.env,
    { plugin: 'demo' },
  );
  if (!resolved.ok) throw new Error('应该解析得出');
  return runLineOf(resolved.steps[2]);
}

function writeCli(home: string, version: string): void {
  const dir = path.join(home, 'workbench', 'opencli', 'toolchain', 'node_modules', '@jackwener', 'opencli');
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ version }), 'utf8');
}

function npm(
  options: {
    version?: string;
    mode?: "install" | "update";
    command?: string;
    plugin?: string;
  } = {},
) {
  vi.stubEnv("DSH_HOME", DSH_HOME);
  vi.stubEnv(ENV, REGISTRY);
  return resolvePluginSource(
    { kind: "npm", package: "opencli-plugin-demo", registryEnv: ENV },
    process.env,
    {
      plugin: "demo",
      ...(options.plugin === undefined ? {} : { plugin: options.plugin }),
      ...(options.command === undefined ? {} : { command: options.command }),
      ...(options.version === undefined ? {} : { version: options.version }),
      ...(options.mode === undefined ? {} : { mode: options.mode }),
    },
  );
}

describe("resolvePluginSource：git / local（一条 `plugin install`）", () => {
  it("git：直接用声明的地址", () => {
    expect(
      resolvePluginSource({ kind: "git", url: "git@x:demo.git" }, {}),
    ).toEqual({
      ok: true,
      steps: [{ kind: 'run', line: "'opencli' plugin install 'git@x:demo.git'", host: true, category: 'finish' }],
      line: "'opencli' plugin install 'git@x:demo.git'",
    });
  });

  it("local：从环境变量读路径（清单里只放变量名）", () => {
    expect(
      resolvePluginSource(
        { kind: "local", env: "X_PLUGIN" },
        { X_PLUGIN: "/opt/plugin" },
      ),
    ).toEqual({
      ok: true,
      steps: [{ kind: 'run', line: "'opencli' plugin install '/opt/plugin'", host: true, category: 'finish' }],
      line: "'opencli' plugin install '/opt/plugin'",
    });
  });

  it("没声明 → not-declared（不许猜地址）", () => {
    expect(resolvePluginSource(undefined, {})).toEqual({
      ok: false,
      problem: "not-declared",
    });
  });

  it("★ local 的变量**没设** → env-missing，并报出是哪个变量", () => {
    expect(resolvePluginSource({ kind: "local", env: "X_PLUGIN" }, {})).toEqual(
      {
        ok: false,
        problem: "env-missing",
        env: "X_PLUGIN",
      },
    );
  });

  it("★ 变量设了但是空的 → 同样当没设（空串不是路径）", () => {
    expect(
      resolvePluginSource(
        { kind: "local", env: "X_PLUGIN" },
        { X_PLUGIN: "   " },
      ),
    ).toEqual({
      ok: false,
      problem: "env-missing",
      env: "X_PLUGIN",
    });
  });

  it("git 地址是空的 → malformed（等于没声明）", () => {
    expect(resolvePluginSource({ kind: "git", url: "  " }, {})).toEqual({
      ok: false,
      problem: "malformed",
    });
  });

  it("两边的空白都裁掉（照抄路径时最容易带上空格）", () => {
    expect(
      resolvePluginSource({ kind: "local", env: "X" }, { X: " /opt/p " }),
    ).toMatchObject({
      ok: true,
      line: "'opencli' plugin install '/opt/p'",
    });
    expect(
      resolvePluginSource({ kind: "git", url: " git@x:y.git " }, {}),
    ).toMatchObject({
      ok: true,
      line: "'opencli' plugin install 'git@x:y.git'",
    });
  });
});

describe("resolvePluginSource：npm（装进工作台自己的隔离运行时）", () => {
  it("★ 首次安装：先立 prefix 目录 + 一条命令 + 三条文件操作 + 兜底 + 收尾，**第一步不是 `-g`**", () => {
    const resolved = npm();

    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;

    expect(resolved.steps.map((step) => step.kind)).toEqual([
      'mkdir',
      'remove',
      'run',
      'mkdir',
      'link',
      'run',
      'run',
    ]);
    expect(resolved.steps[0]).toEqual({ kind: 'mkdir', path: PREFIX, category: 'prepare' });
    expect(resolved.steps[1]).toEqual({ kind: 'remove', path: PEER_DIR, category: 'prepare' });
    expect(resolved.steps[2]).toEqual({
      kind: 'run',
      line:
        `pnpm add --dir '${PREFIX}' 'opencli-plugin-demo@latest' ` +
        `--registry '${REGISTRY}' --config.cache-dir='${at('pnpm-cache')}' --config.state-dir='${at('pnpm-state')}' --allow-build='opencli-plugin-demo'`,
      category: 'install',
    });
    expect(resolved.steps[3]).toEqual({ kind: 'mkdir', path: PEER_PARENT, category: 'wire' });
    expect(resolved.steps[4]).toEqual({
      kind: 'link',
      target: PEER_TARGET,
      path: PEER_DIR,
      category: 'wire',
    });
    expect(resolved.steps[5]).toEqual({
      kind: 'run',
      line: "'opencli' plugin uninstall 'demo'",
      optional: true,
      host: true,
      category: 'finish',
    });
    expect(resolved.steps[6]).toEqual({
      kind: 'run',
      line: `'opencli' plugin install '${INSTALLED_DIR}'`,
      env: { NPM_CONFIG_REGISTRY: REGISTRY },
      host: true,
      category: 'finish',
    });
  });

  it("★ peer 链接在 `pnpm add` 之前先拆掉：pnpm 清理 extraneous 时不会顺着它把 toolchain 清空", () => {
    const resolved = npm();

    if (!resolved.ok) throw new Error("应该解析得出");
    const removed = resolved.steps.findIndex((step) => step.kind === 'remove' && step.path === PEER_DIR);
    const added = resolved.steps.findIndex((step) => step.kind === 'run' && step.line.startsWith('pnpm add'));

    expect(removed).toBeGreaterThanOrEqual(0);
    expect(added).toBeGreaterThan(removed);
    expect(resolved.steps.some((step) => step.kind === 'link' && step.path === PEER_DIR)).toBe(true);
  });

  it("★ 只有 opencli 那两条命令步走宿主通道；`pnpm add --dir` 与文件操作照旧受沙箱保护", () => {
    const resolved = npm();

    if (!resolved.ok) throw new Error("应该解析得出");
    const hosted = resolved.steps.flatMap((step, index) => ('host' in step && step.host === true ? [index] : []));

    expect(hosted).toEqual([5, 6]);
    const pnpm = resolved.steps[2];
    expect(pnpm !== undefined && 'host' in pnpm).toBe(false);
    const upgrade = npm({ mode: 'update' });
    if (!upgrade.ok) throw new Error("应该解析得出");
    expect(upgrade.steps.some((step) => 'host' in step && step.host === true)).toBe(false);
  });

  it("★ git / 本地目录那条 `plugin install` 也走宿主通道（opencli 自己还要在插件目录里跑 npm install）", () => {
    const git = resolvePluginSource({ kind: "git", url: "git@x:demo.git" }, {});

    if (!git.ok) throw new Error("应该解析得出");
    expect(git.steps[0]).toMatchObject({ kind: 'run', host: true });
  });

  it("★ 干净机器：`pnpm add --dir` 之前必须先建 prefix，且 store 目录不在 prefix 之下（pnpm 自建）", () => {
    const resolved = npm();

    if (!resolved.ok) throw new Error("应该解析得出");
    const kinds = resolved.steps.map((step) => step.kind);

    expect(kinds[0]).toBe('mkdir');
    expect(resolved.steps[0]).toEqual({ kind: 'mkdir', path: PREFIX, category: 'prepare' });
    expect(kinds.indexOf('mkdir')).toBeLessThan(kinds.indexOf('run'));
    expect(runLineOf(resolved.steps[2])).toContain(`--dir '${PREFIX}'`);
    expect(runLineOf(resolved.steps[2])).not.toContain('--store-dir');
    expect(at('pnpm-store').startsWith(`${PREFIX}${path.sep}`)).toBe(false);
  });

  it("★ peer 链接必须「先删再链」（那份副本会让结构化错误降级成 UNKNOWN，界面就没有「去登录」）", () => {
    const resolved = npm();

    if (!resolved.ok) throw new Error("应该解析得出");
    const kinds = resolved.steps.map((step) => step.kind);

    expect(kinds.indexOf('remove')).toBeGreaterThanOrEqual(0);
    expect(kinds.indexOf('remove')).toBeLessThan(kinds.indexOf('link'));
    expect(JSON.stringify(resolved.steps)).not.toContain('ln -sfn');
  });

  it("★ 注册表走 `env` 字段，不拼 `NAME=` 前缀（命令行里只有命令本身）", () => {
    const resolved = npm();

    if (!resolved.ok) throw new Error("应该解析得出");
    const env = resolved.steps.at(-1);

    expect(env).toEqual({
      kind: 'run',
      line: `'opencli' plugin install '${INSTALLED_DIR}'`,
      env: { NPM_CONFIG_REGISTRY: REGISTRY },
      host: true,
      category: 'finish',
    });
    expect(JSON.stringify(resolved.steps.filter((step) => step.kind === 'run'))).not.toContain('NPM_CONFIG_REGISTRY=');
    expect(resolved.line).toContain(`NPM_CONFIG_REGISTRY='${REGISTRY}'`);
  });

  it("★ win32 下每一步都渲染得出来，且没有 POSIX-only 编排", () => {
    const resolved = npm();

    if (!resolved.ok) throw new Error("应该解析得出");
    for (const step of resolved.steps) {
      const text = planStepText(step, 'win32');
      for (const token of POSIX_ONLY) {
        expect(text, `${step.kind}: ${text}`).not.toContain(token);
      }
      expect(text).not.toMatch(BARE_ENV_PREFIX);
    }
    const line = planLineOf(resolved.steps, 'win32');
    for (const token of POSIX_ONLY) expect(line).not.toContain(token);
    expect(line).not.toMatch(BARE_ENV_PREFIX);
    expect(line).toContain("$env:NPM_CONFIG_REGISTRY=");
    const link = resolved.steps.find((step) => step.kind === 'link');
    if (link === undefined) throw new Error('计划里该有一条链接步');
    expect(planStepText(link, 'win32')).toContain('-ItemType Junction');
  });

  it("★ 人可照做的一行 = 把步骤按顺序连起来（没有 `|| true` 那种 shell 包装）", () => {
    const resolved = npm();

    if (!resolved.ok) throw new Error("应该解析得出");
    if (process.platform === 'win32') {
      expect(resolved.line).toContain('New-Item -ItemType Directory');
      expect(resolved.line).toContain("pnpm add --dir");
      expect(resolved.line).toContain('-ItemType Junction');
      return;
    }
    expect(resolved.line).toBe(
      [
        `mkdir -p '${PREFIX}'`,
        `rm -rf '${PEER_DIR}'`,
        `pnpm add --dir '${PREFIX}' 'opencli-plugin-demo@latest' ` +
          `--registry '${REGISTRY}' --config.cache-dir='${at('pnpm-cache')}' --config.state-dir='${at('pnpm-state')}' --allow-build='opencli-plugin-demo'`,
        `mkdir -p '${PEER_PARENT}'`,
        `rm -rf '${PEER_DIR}' && ln -s '${PEER_TARGET}' '${PEER_DIR}'`,
        "'opencli' plugin uninstall 'demo'",
        `NPM_CONFIG_REGISTRY='${REGISTRY}' 'opencli' plugin install '${path.join(PREFIX, 'node_modules', 'opencli-plugin-demo')}'`,
      ].join(' && '),
    );
  });

  it("版本号可以是具体的（升级时传源上那一版）", () => {
    const resolved = npm({ version: "1.0.40" });

    if (!resolved.ok) throw new Error("应该解析得出");
    expect(runLineOf(resolved.steps[2])).toContain(
      "'opencli-plugin-demo@1.0.40'",
    );
  });

  it("★ 升级（mode: update）只重装 prefix + peer 链接：那两步即生效，不必再 plugin install", () => {
    const resolved = npm({ version: "1.0.40", mode: "update" });

    if (!resolved.ok) throw new Error("应该解析得出");
    expect(resolved.steps.map((step) => step.kind)).toEqual([
      'mkdir',
      'remove',
      'run',
      'mkdir',
      'link',
    ]);
    expect(resolved.steps[0]).toEqual({ kind: 'mkdir', path: PREFIX, category: 'prepare' });
    expect(runLineOf(resolved.steps[2])).toContain(
      "'opencli-plugin-demo@1.0.40'",
    );
    expect(resolved.line).not.toContain("plugin install");
    expect(resolved.line).not.toContain("plugin uninstall");
  });

  it("用同一条 opencli 命令（探测与装不能各用一条 —— 否则装到别处去了）", () => {
    const resolved = npm({ command: "/opt/wb/bin/opencli" });

    if (!resolved.ok) throw new Error("应该解析得出");
    expect(kindOf(resolved.steps.at(-1))).toBe('run');
    expect(runLineOf(resolved.steps.at(-1))).toContain(
      `'/opt/wb/bin/opencli' plugin install`,
    );
  });

  it('★ 变量没设、清单也没给缺省地址 → env-missing，并报出是哪个变量（界面据此说"先设它"）', () => {
    vi.stubEnv("DSH_HOME", DSH_HOME);
    vi.stubEnv(ENV, "");

    expect(
      resolvePluginSource(
        { kind: "npm", package: "opencli-plugin-demo", registryEnv: ENV },
        process.env,
      ),
    ).toEqual({ ok: false, problem: "env-missing", env: ENV });
  });

  it("★ 变量没设、清单给了缺省地址 → 用它（别再让用户去终端 export）", () => {
    vi.stubEnv("DSH_HOME", DSH_HOME);
    vi.stubEnv(ENV, "");

    const resolved = resolvePluginSource(
      {
        kind: "npm",
        package: "opencli-plugin-demo",
        registryEnv: ENV,
        registryDefault: "https://npm.example.com/module-own",
      },
      process.env,
    );

    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.line).toContain(
      "--registry 'https://npm.example.com/module-own'",
    );
    expect(resolved.steps.at(-1)).toMatchObject({
      env: { NPM_CONFIG_REGISTRY: "https://npm.example.com/module-own" },
    });
  });

  it("★ 环境变量设了 → **它压过**缺省地址（换环境的机器只改这一处）", () => {
    vi.stubEnv("DSH_HOME", DSH_HOME);
    vi.stubEnv(ENV, REGISTRY);

    const resolved = resolvePluginSource(
      {
        kind: "npm",
        package: "opencli-plugin-demo",
        registryEnv: ENV,
        registryDefault: "https://npm.example.com/module-own",
      },
      process.env,
    );

    if (!resolved.ok) throw new Error("应该解析得出");
    expect(resolved.line).toContain(`--registry '${REGISTRY}'`);
    expect(resolved.steps.at(-1)).toMatchObject({
      env: { NPM_CONFIG_REGISTRY: REGISTRY },
    });
    expect(resolved.line).not.toContain("module-own");
    expect(JSON.stringify(resolved.steps)).not.toContain("module-own");
  });

  it("包名是空的 → malformed（等于没声明）", () => {
    vi.stubEnv("DSH_HOME", DSH_HOME);
    vi.stubEnv(ENV, REGISTRY);

    expect(
      resolvePluginSource(
        { kind: "npm", package: "  ", registryEnv: ENV },
        process.env,
      ),
    ).toEqual({
      ok: false,
      problem: "malformed",
    });
  });

  it("没给插件名时不编一个兜底卸载（名字不许猜）", () => {
    const resolved = npm({ plugin: "" });

    if (!resolved.ok) throw new Error("应该解析得出");
    expect(resolved.steps).toHaveLength(6);
    expect(resolved.steps[0]).toEqual({ kind: 'mkdir', path: PREFIX, category: 'prepare' });
    expect(resolved.line).not.toContain("plugin uninstall");
  });
});

describe("pnpm 的 store 不再手写（同一个来源：执行缝 env）", () => {
  function atHome(home: string, ...parts: string[]): string {
    return path.join(home, 'workbench', 'opencli', ...parts);
  }

  it("★ 既有 plugins-npm/node_modules 记着别的 store 也不再照抄", () => {
    const home = tempHome(atHome('/tmp/other-home', 'npm-cache'));
    const line = npmAt(home);

    expect(line).not.toContain('--store-dir');
  });
});

describe("resolvePluginSource：2.2.x 用户 adapter 站点", () => {
  it("★ npm 装包后链成站点，整份计划不出现 plugin 命令", () => {
    const home = tempHome(undefined);
    vi.stubEnv("DSH_HOME", home);
    vi.stubEnv(ENV, REGISTRY);
    writeCli(home, '2.2.0');

    const resolved = resolvePluginSource(
      { kind: "npm", package: "opencli-plugin-demo", registryEnv: ENV },
      process.env,
      { plugin: "demo", version: "1.2.3" },
    );

    if (!resolved.ok) throw new Error("应该解析得出");
    const site = path.join(home, "workbench", "opencli", "home", ".opencli", "clis", "demo");
    const target = path.join(home, "workbench", "opencli", "plugins-npm", "node_modules", "opencli-plugin-demo");
    expect(resolved.steps.some((step) => step.kind === "run" && step.line.includes(" plugin "))).toBe(false);
    expect(resolved.steps).toContainEqual({ kind: "link", target, path: site, category: "finish" });
    const pnpmAt = resolved.steps.findIndex((step) => step.kind === "run" && step.line.includes("pnpm add"));
    const linkAt = resolved.steps.findIndex((step) => step.kind === "link" && step.path === site);
    expect(pnpmAt).toBeGreaterThanOrEqual(0);
    expect(linkAt).toBeGreaterThan(pnpmAt);
  });

  it("没给站点名时按包名推，不瞎猜", () => {
    const home = tempHome(undefined);
    vi.stubEnv("DSH_HOME", home);
    vi.stubEnv(ENV, REGISTRY);
    writeCli(home, '2.2.0');

    const resolved = resolvePluginSource(
      { kind: "npm", package: "@team/opencli-plugin-demo", registryEnv: ENV },
      process.env,
      { version: "1.2.3" },
    );

    if (!resolved.ok) throw new Error("应该解析得出");
    expect(resolved.steps).toContainEqual({
      kind: "link",
      target: path.join(home, "workbench", "opencli", "plugins-npm", "node_modules", "@team", "opencli-plugin-demo"),
      path: path.join(home, "workbench", "opencli", "home", ".opencli", "clis", "demo"),
      category: "finish",
    });
  });

  it("remove 只删站点链接；给了包名再删隔离前缀里的包", () => {
    const home = tempHome(undefined);
    vi.stubEnv("DSH_HOME", home);
    writeCli(home, '2.2.0');

    const site = path.join(home, "workbench", "opencli", "home", ".opencli", "clis", "demo");
    const onlyLink = resolvePluginSource(undefined, {}, { plugin: "demo", mode: "remove" });
    if (!onlyLink.ok) throw new Error("应该解析得出");
    expect(onlyLink.steps).toEqual([{ kind: "remove", path: site, category: "finish" }]);

    const withPackage = resolvePluginSource(undefined, {}, {
      plugin: "demo",
      package: "opencli-plugin-demo",
      mode: "remove",
    });
    if (!withPackage.ok) throw new Error("应该解析得出");
    expect(withPackage.steps).toEqual([
      { kind: "remove", path: site, category: "finish" },
      {
        kind: "remove",
        path: path.join(home, "workbench", "opencli", "plugins-npm", "node_modules", "opencli-plugin-demo"),
        category: "finish",
      },
    ]);
    expect(onlyLink.line).not.toMatch(/\bplugin (?:install|uninstall|update)\b/);
  });

  it("remove 覆盖声明的全部来源，不按第一个来源猜", () => {
    const home = tempHome(undefined);
    vi.stubEnv("DSH_HOME", home);
    writeCli(home, '2.2.0');

    const resolved = resolvePluginSource(undefined, {}, {
      plugin: "demo",
      mode: "remove",
      sources: [
        { kind: "npm", package: "opencli-plugin-demo" },
        { kind: "git", url: "git@x:demo.git" },
        { kind: "local", path: "/opt/local-plugin" },
      ],
    });
    if (!resolved.ok) throw new Error("应该解析得出");
    expect(resolved.steps).toEqual([
      {
        kind: "remove",
        path: path.join(home, "workbench", "opencli", "home", ".opencli", "clis", "demo"),
        category: "finish",
      },
      {
        kind: "remove",
        path: path.join(home, "workbench", "opencli", "plugins-npm", "node_modules", "opencli-plugin-demo"),
        category: "finish",
      },
      {
        kind: "remove",
        path: path.join(home, "workbench", "opencli", "plugins-git", "demo"),
        category: "finish",
      },
    ]);
  });

  it("update 无来源不再拼 plugin update；有 npm 来源会重装并重链", () => {
    const home = tempHome(undefined);
    vi.stubEnv("DSH_HOME", home);
    vi.stubEnv(ENV, REGISTRY);
    writeCli(home, '2.2.0');

    expect(resolvePluginSource(undefined, {}, { plugin: "demo", mode: "update" })).toEqual({
      ok: false,
      problem: "not-declared",
    });
    const resolved = resolvePluginSource(
      { kind: "npm", package: "opencli-plugin-demo", registryEnv: ENV },
      process.env,
      { plugin: "demo", version: "1.2.3", mode: "update" },
    );
    if (!resolved.ok) throw new Error("应该解析得出");
    expect(resolved.steps.some((step) => step.kind === "run" && step.line.includes(" plugin "))).toBe(false);
    expect(resolved.steps).toContainEqual({
      kind: "link",
      target: path.join(home, "workbench", "opencli", "plugins-npm", "node_modules", "opencli-plugin-demo"),
      path: path.join(home, "workbench", "opencli", "home", ".opencli", "clis", "demo"),
      category: "finish",
    });
  });

  it("local 直接链本地插件根目录，解除只删链接", () => {
    const home = tempHome(undefined);
    vi.stubEnv("DSH_HOME", home);
    writeCli(home, '2.2.0');
    vi.stubEnv("DSH_WB_TEST_LOCAL", "/opt/local-plugin");

    const resolved = resolvePluginSource(
      { kind: "local", env: "DSH_WB_TEST_LOCAL" },
      process.env,
      { plugin: "demo" },
    );

    if (!resolved.ok) throw new Error("应该解析得出");
    const site = path.join(home, "workbench", "opencli", "home", ".opencli", "clis", "demo");
    expect(resolved.steps).toEqual([
      { kind: "link", target: "/opt/local-plugin", path: site, category: "finish" },
    ]);
    const removed = resolvePluginSource(
      { kind: "local", env: "DSH_WB_TEST_LOCAL" },
      process.env,
      { plugin: "demo", mode: "remove" },
    );
    if (!removed.ok) throw new Error("应该解析得出");
    expect(removed.steps).toEqual([{ kind: "remove", path: site, category: "finish" }]);
  });

  it("git 拉到托管目录并链成站点；更新用 fetch/checkout，ref 生效", () => {
    const home = tempHome(undefined);
    vi.stubEnv("DSH_HOME", home);
    writeCli(home, '2.2.0');
    const source = { kind: "git" as const, url: "git@x:demo.git", ref: "v1" };
    const site = path.join(home, "workbench", "opencli", "home", ".opencli", "clis", "demo");
    const managed = path.join(home, "workbench", "opencli", "plugins-git", "demo");

    const installed = resolvePluginSource(source, {}, { plugin: "demo" });
    if (!installed.ok) throw new Error("应该解析得出");
    expect(installed.steps).toContainEqual({
      kind: "run",
      line: `git clone 'git@x:demo.git' '${managed}'`,
      category: "install",
    });
    expect(installed.steps.some((step) => step.kind === "run" && step.line.includes("checkout 'v1'"))).toBe(true);
    expect(installed.steps).toContainEqual({ kind: "link", target: managed, path: site, category: "finish" });
    expect(installed.steps.some((step) => step.kind === "run" && /\bplugin (?:install|uninstall|update|list)\b/.test(step.line))).toBe(false);

    mkdirSync(managed, { recursive: true });
    const updated = resolvePluginSource(source, {}, { plugin: "demo", mode: "update" });
    if (!updated.ok) throw new Error("应该解析得出");
    expect(
      updated.steps.some((step) => step.kind === "run" && step.line.includes(`git -C '${managed}' fetch origin 'v1'`)),
    ).toBe(true);
    expect(updated.steps).toContainEqual({ kind: "link", target: managed, path: site, category: "finish" });

    const removed = resolvePluginSource(source, {}, { plugin: "demo", mode: "remove" });
    if (!removed.ok) throw new Error("应该解析得出");
    expect(removed.steps).toEqual([
      { kind: "remove", path: site, category: "finish" },
      { kind: "remove", path: managed, category: "finish" },
    ]);
  });

  it("★ 新模型所有来源与模式：生成的计划都不出现 plugin 子命令", () => {
    const home = tempHome(undefined);
    vi.stubEnv("DSH_HOME", home);
    vi.stubEnv(ENV, REGISTRY);
    vi.stubEnv("DSH_WB_TEST_LOCAL", "/opt/local-plugin");
    writeCli(home, "2.2.0");

    const sources = [
      { kind: "npm" as const, package: "opencli-plugin-demo", registryEnv: ENV },
      { kind: "git" as const, url: "git@x:demo.git", ref: "v1" },
      { kind: "local" as const, env: "DSH_WB_TEST_LOCAL" },
    ];
    for (const source of sources) {
      for (const mode of ["install", "update", "remove"] as const) {
        const resolved = resolvePluginSource(source, process.env, {
          plugin: "demo",
          ...(mode === "install" ? {} : { mode }),
        });
        if (!resolved.ok) throw new Error(`${source.kind}/${mode} 应该解析得出`);
        for (const step of resolved.steps) {
          if (step.kind !== "run") continue;
          expect(step.line).not.toMatch(/\bplugin (?:install|uninstall|update|list)\b/);
        }
      }
    }
  });
});

describe("resolvePluginSource：卸与无来源更新兜底", () => {
  it("remove 给出旧插件模型的卸载计划", () => {
    expect(
      resolvePluginSource(undefined, {}, { command: 'opencli', plugin: 'demo', mode: 'remove' }),
    ).toEqual({
      ok: true,
      steps: [{ kind: 'run', line: "'opencli' plugin uninstall 'demo'" }],
      line: "'opencli' plugin uninstall 'demo'",
    });
  });

  it("update 在没有来源时给出旧插件模型的更新兜底计划", () => {
    expect(
      resolvePluginSource(undefined, {}, { command: 'opencli', plugin: 'inventory', mode: 'update' }),
    ).toEqual({
      ok: true,
      steps: [{ kind: 'run', line: "'opencli' plugin update 'inventory'" }],
      line: "'opencli' plugin update 'inventory'",
    });
  });

  it("没给插件名 → malformed（不许猜名字）", () => {
    expect(resolvePluginSource(undefined, {}, { mode: 'remove' })).toEqual({ ok: false, problem: 'malformed' });
    expect(resolvePluginSource(undefined, {}, { mode: 'update' })).toEqual({ ok: false, problem: 'malformed' });
  });

  it("命令用传进来的那个", () => {
    expect(
      resolvePluginSource(undefined, {}, { command: '/opt/wb/bin/opencli', plugin: 'demo', mode: 'remove' }),
    ).toMatchObject({ ok: true, line: "'/opt/wb/bin/opencli' plugin uninstall 'demo'" });
  });

  it("有来源的 update 不变（照旧按来源生成计划）", () => {
    const resolved = resolvePluginSource(
      { kind: 'git', url: 'git@x:demo.git' },
      {},
      { plugin: 'demo', mode: 'update' },
    );
    if (!resolved.ok) throw new Error("应该解析得出");
    expect(resolved.line).toBe("'opencli' plugin install 'git@x:demo.git'");
  });
});
