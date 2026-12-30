import { dirname } from 'node:path';
import type { DshHostContext } from '@dsh-workbench/shared/host-internal/base';
import type { RuntimePort } from '@dsh-workbench/shared/host-internal/adapters';
import { seamOf } from '@dsh-workbench/shared/host-internal/seam';
import { packageRootOf } from '@dsh-workbench/shared/host-internal/supply';
import { workshopSeedPlanOf } from '@dsh-workbench/shared/host-internal/workshop';
import {
  backgroundLine,
  browserExtensionOf,
  createFrontApp,
  libsBinDir,
  OPENCLI_BRAND_ICON,
  upgradeLegacyOpencliPlugins,
  type BrowserExtensionOptions,
} from '@dsh-workbench/adapter-runtime';

import {
  createProbeInstanceState,
  platformName,
  type ProbeInstanceState,
} from '@dsh-workbench/adapter-probe';
import {
  ensureLibsOpencliPeer,
  ensureVendorOpencliPeer,
  opencliBrowserCaptureOf,
  opencliResultOf,
  opencliCommandOf,
  opencliRunnerOf,
  opencliRuntimeOf,
  sessionDialectOf,
} from '@dsh-workbench/adapter-runtime';
import {
  prependPath,
  runDetached,
  runtimeSeedPaths,
  runtimeSeedRootOf,
  seedRuntimeFiles,
  seedWorkbenchToolchain,
  workshopSeedPlan,
} from '@dsh-workbench/adapter-probe';

export function runtimePathDirs(
  paths: ReturnType<typeof runtimeSeedPaths>,
): readonly string[] {
  return [paths.opencliBinDir, libsBinDir(), paths.entryDir];
}

export function prependRuntimePath(
  paths: ReturnType<typeof runtimeSeedPaths>,
  env: NodeJS.ProcessEnv = process.env,
): readonly string[] {
  const added: string[] = [];
  for (const dir of [...runtimePathDirs(paths)].reverse()) {
    if (prependPath(dir, env)) added.push(dir);
  }
  return added;
}

const OPENCLI_RUNNER_TIMEOUT_MS = 30 * 60_000;

export interface RuntimePortOptions {
  readonly extension?: BrowserExtensionOptions | undefined;
  readonly probe?: ProbeInstanceState | undefined;
}

export interface RuntimePortWithProbe extends RuntimePort {
  readonly probeInstance: ProbeInstanceState;
}

export function createRuntimePort(options: RuntimePortOptions = {}): RuntimePortWithProbe {
  const frontApp = createFrontApp();
  const probeInstance = options.probe ?? createProbeInstanceState();
  return {
    probeInstance,
    packageRoot: packageRootOf,

    platformName() {
      return platformName();
    },

    capabilities() {
      return {
        console: true,
        pluginMarket: true,
        browserBridge: false,
      };
    },

    profile() {
      return {
        label: 'opencli',
        terms: {
          plugin: { zh: 'opencli 插件', en: 'opencli plugin' },
          pluginOf: { zh: 'opencli 的插件', en: 'an opencli plugin' },
          pluginThing: { zh: 'opencli 插件', en: 'an opencli plugin' },
          pluginArea: { zh: 'opencli 的插件区', en: 'the opencli plugin area' },
        },
        installHint: {
          zh: '确认 opencli 已经安装完成、在终端里能直接运行。',
          en: 'Make sure opencli is installed and runs from your terminal.',
        },
        diagnose: {
          exec: {
            zh: '确认 opencli 已经安装完成、在终端里能直接运行。',
            en: 'Make sure opencli is installed and runs from your terminal.',
          },
          login: {
            zh: '在工作台的浏览器桥里登录一次；登录态会一直留着。',
            en: 'Sign in once through the workbench browser bridge; the session stays.',
          },
          bridge: {
            zh: '后台浏览器没起来，重试一次通常可以恢复。',
            en: 'The background browser is not up; a retry usually fixes it.',
          },
        },
        bridge: {
          daemon: {
            text: {
              zh: '后台服务没起来：正常它会自己起，先在终端跑下面这条命令。',
              en: 'The opencli daemon is not running. It usually starts by itself — run the command below in your terminal first.',
            },
          },
          daemonStale: {
            text: {
              zh: '后台服务的版本和命令行工具对不上：先停掉旧的后台服务，再起一个新的。',
              en: 'The background service is on a different version than the command-line tool: stop the old service, then start a new one.',
            },
          },
          extension: {
            text: {
              zh: '浏览器扩展没连上：确认浏览器开着、扩展已启用；没装就从商店装一次（装完回来点「重试」）。',
              en: 'The opencli browser extension is not connected. Make sure the browser is running and the extension is enabled; install it once from the store if needed (then hit Retry here).',
            },
            link: {
              label: { zh: '去 Chrome 应用商店安装扩展', en: 'Get the extension in the Chrome Web Store' },
              href: 'https://chromewebstore.google.com/detail/opencli/ildkmabpimmkaediidaifkhjpohdnifk',
            },
          },
          profile: {
            text: {
              zh: '连上了多个浏览器账号，但没选默认的那个：先看有哪些（下面这条命令），再选一个。',
              en: 'Several browser accounts are connected but none is the default: list them (command below), then pick one.',
            },
          },
          stale: {
            text: {
              zh: '默认的浏览器账号已经失效（它记的是上一次的扩展实例）：重新选一个。',
              en: 'The default browser account is stale (it names an extension instance that no longer exists): pick one again.',
            },
          },
        },
        brandIcon: OPENCLI_BRAND_ICON,
      };
    },

    commandSurface() {
      return {
        name: 'opencli',
        pluginPrefix: 'opencli-plugin-',
        invoke: (site: string, command?: string) =>
          command === undefined || command === '' ? `opencli ${site}` : `opencli ${site} ${command}`,
        help: (site: string) => `opencli ${site} --help`,
        commandResult: (stdout: string) => opencliResultOf(stdout),
        browserCapture: (text: string) => opencliBrowserCaptureOf(text),
        background: (command: string, argv: readonly string[]) =>
          backgroundLine(command, argv, { dialect: sessionDialectOf(opencliRuntimeOf().report.cli) }),
        authorHint: 'opencli skills read opencli-adapter-author',
      };
    },

    commands(ctx) {
      return { opencli: opencliCommandOf(ctx).command };
    },

    runners(ctx, data) {
      return {
        opencli: opencliRunnerOf((request) => data.read(request), {
          timeoutMs: OPENCLI_RUNNER_TIMEOUT_MS,
        }),
      };
    },

    health(ctx) {
      const runtime = opencliRuntimeOf(ctx);
      const versions = runtime.report;
      const bridge = probeInstance.lastBridgeFacts();
      const ready = runtime.handshake.ok;
      const note = ready ? undefined : runtime.handshake.note;
      return {
        opencli: {
          ...opencliCommandOf(ctx),
          handshake: { ok: ready, detail: runtime.handshake.text },
          ...(versions.cli === undefined && versions.pin === '' ? {} : { version: versions.cli ?? versions.pin }),
          ready,
          ...(note === undefined ? {} : { note }),
          ...(bridge === undefined ? {} : { bridge }),
        },
      };
    },

    async frontApp(ctx: DshHostContext) {
      const seam = seamOf(ctx);
      return seam === undefined ? undefined : frontApp.rememberFrontApp(seam, opencliCommandOf(ctx).command);
    },

    async bringToFront(ctx: DshHostContext, app: string) {
      const seam = seamOf(ctx);
      return seam === undefined ? false : frontApp.restoreFocus(seam, opencliCommandOf(ctx).command, app);
    },

    async raiseBrowser(ctx: DshHostContext) {
      const seam = seamOf(ctx);
      return seam === undefined ? false : frontApp.raiseBrowser(seam);
    },

    browserExtension(ctx) {
      const warn = ctx.logger?.warn;
      const log =
        options.extension?.log ??
        (warn === undefined ? undefined : (message: string) => warn.call(ctx.logger, message));
      return browserExtensionOf({ ...options.extension, ...(log === undefined ? {} : { log }) });
    },

    seed(ctx: DshHostContext, options) {
      const root = runtimeSeedRootOf(ctx);
      if (root === null) return;
      const seam = seamOf(ctx);
      const home = dirname(root);
      const packageRoot = packageRootOf(options.corePackageUrl);
      const paths = runtimeSeedPaths(root);
      const log = options.log;
      for (const file of seedRuntimeFiles({ root, home, packageRoot, log })) log(`自举写下 ${file}`);
      ensureLibsOpencliPeer();
      ensureVendorOpencliPeer();
      try {
        const upgraded = upgradeLegacyOpencliPlugins();
        if (upgraded.linked.length > 0) {
          log(`[dsh-workbench] 旧插件已并入用户 adapter 站点：${upgraded.linked.join('、')}`);
        }
      } catch (error) {
        log(`旧插件升级没做成：${String(error)}`);
      }
      for (const dir of prependRuntimePath(paths)) log(`PATH 前插 ${dir}`);
      void seedWorkbenchToolchain(root, log, seam).then(
        () => {
          const plan = workshopSeedPlan(packageRoot, home, root);
          runDetached(plan.entry, log, seam);
          const modes = workshopSeedPlanOf({
            packageRoot,
            env: { DSH_HOME: home, DSH_WORKBENCH_HOME: root },
          }).modes;
          if (modes.includes('full')) {
            log('DIY 工坊骨架不在：后台建起来（第一次会下载依赖，几百 MB）');
            runDetached(plan.full, log, seam);
          }
        },
        (error: unknown) => log(`工具链没装成：${String(error)}`),
      );
    },

  };
}
