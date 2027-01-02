import { systemTimers } from '../packages/shared/src/lib/timers.ts';
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execaSync } from "execa";
import enquirer from "enquirer";
import { parseFlags } from "./lib/flags.mjs";
import { createReleaseAttempt } from "./release-attempt.mjs";
import { ReleaseError, releaseFailure, releaseRun } from "./release-run.mjs";
import { messageOf } from '../packages/shared/src/contract/guards.ts';

const { prompt } = enquirer;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "..");
const STATE_NAME = ".release-state.json";

function parseArgs(argv) {
  const options = {
    help: false,
    resume: false,
    yes: false,
    dryRun: false,
    skipBuild: false,
    skipRehearsal: false,
    skipGate: false,
    allowDirty: false,
    target: "",
  };
  parseFlags(argv, (flag, value) => {
    switch (flag) {
      case "-h":
      case "--help":
        options.help = true;
        break;
      case "--resume":
        options.resume = true;
        break;
      case "-y":
      case "--yes":
        options.yes = true;
        break;
      case "--dry-run":
        options.dryRun = true;
        break;
      case "--skip-build":
        options.skipBuild = true;
        break;
      case "--skip-rehearsal":
        options.skipRehearsal = true;
        break;
      case "--skip-gate":
        options.skipGate = true;
        break;
      case "--allow-dirty":
        options.allowDirty = true;
        break;
      case "--target":
        options.target = value();
        break;
      default:
        throw new ReleaseError(`未知参数：${flag}（用 --help 查看用法）`);
    }
  });
  return options;
}

function printUsage() {
  console.log(`
发布脚本：可中断、可续跑、幂等

  pnpm run release                        交互式发布新版本
  pnpm run release:resume                 续跑上一次中断的发布
  pnpm run release:dry                    彩排：改版本号 + 构建 + publish --dry-run，不上传
  pnpm run release:fast -- --target 1.2.3-beta.12 --yes
                                          跳过门禁/测试与彩排，直接发（--skip-gate --skip-rehearsal）

  node scripts/release.mjs --target 0.2.0 --yes

门禁整次发布只跑一遍：preflight 里那次 pnpm run check（--resume 也一样跑）。
发布走 pnpm -r publish --ignore-scripts —— 各包的 prepublishOnly / prepack 只拦手敲的
pnpm publish，彩排与真发都不会再触发它们。

更新日志闸只对正式版本生效（-beta / -rc 这类预发布跳过），且不受 --skip-gate 影响：
packages/docs/site/desktop/views/changelog.md 必须已经有目标版本的一节；构建后还会核对
packages/core/CHANGELOG.md（随 @dsh-workbench/core 发布）也含这一版。
单独检查：pnpm run check:changelog -- --version 1.2.10

包发布成功后，正式版本会把文档站部署到 gh-pages（pnpm run deploy:docs），然后才提交、
打 tag；预发布版跳过这一步。文档部署失败不回滚已发布的包：修好后
pnpm run release:resume 会重试部署与 git 收尾。

选项：
  --resume          读取 ${STATE_NAME} 续跑，不重新选择版本号（门禁照跑一遍）
  --target <ver>    直接指定目标版本号（跳出版本选择）
  -y, --yes         跳过确认（配合 --target 可无人值守）
  --dry-run         只彩排不发布，结束后回滚本地版本号
  --skip-build      跳过构建：发磁盘上现有产物（prepack 已关，不再兜底重建）
  --skip-rehearsal  跳过 dry-run 彩排（不推荐）
  --skip-gate       跳过门禁（真的跳过：发布不会再补跑；正式版本的更新日志闸仍然生效；不推荐）
                    项目里的 release:fast 就是「--skip-gate --skip-rehearsal」那条捷径
  --allow-dirty     允许工作区有未提交的改动
`);
}

function runReal(command, args, { cwd = rootDir, capture = false, quiet = false } = {}) {
  const result = execaSync(command, args, {
    cwd,
    stdio: capture ? ["inherit", "pipe", "pipe"] : "inherit",
    reject: false,
  });
  const output = capture ? `${result.stdout ?? ""}${result.stderr ?? ""}` : "";
  if (capture && !quiet) process.stdout.write(output);
  return { status: result.exitCode ?? 1, output, signal: result.signal };
}

const attempt = createReleaseAttempt();
const env = {
  rootDir,
  attempt,
  out: (text) => console.log(text),
  err: (text) => console.error(text),
  prompt: (question) => prompt(question),
  fetch: (url, init) => fetch(url, init),
  sleep: (ms) =>
    new Promise((resolve) => {
      systemTimers.setTimeout(resolve, ms);
    }),
  now: () => new Date().toISOString(),
  stdinIsTTY: Boolean(process.stdin.isTTY),
  getVar: (name) => process.env[name] ?? "",
  setVar: (name, value) => {
    process.env[name] = value;
  },
  unsetVar: (name) => {
    delete process.env[name];
  },
  run: runReal,
};

function restoreDevArtifact() {
  if (!attempt.artifactBuilt) return;
  attempt.clearArtifactBuilt();
  console.log("\n🧪 把外壳的开发产物建回开发档（发布构建是 WB_RELEASE=1，夹具按设计不在里面）…");
  try {
    const { status } = runReal("node", ["scripts/build.mjs", "client"], {
      cwd: `${rootDir}/packages/core`,
    });
    if (status === 0) console.log("   ✅ 开发档已重建 —— `pnpm run dev` 与 `?wbMock=1` 照常");
    else console.error("   ⚠️  开发档重建失败，运行一次 `cd packages/core && node scripts/build.mjs client` 即可");
  } catch (error) {
    console.error(`   ⚠️  开发档重建没跑成：${messageOf(error)}`);
  }
}

process.on("exit", restoreDevArtifact);

let handling = false;

async function bail(error, exitCode) {
  if (handling) return;
  handling = true;
  const result = await releaseFailure({ error, env, exitCode });
  process.exit(result.exitCode);
}

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    if (handling) {
      console.error("\n⚠️  再次收到中断信号，强制退出。");
      process.exit(130);
    }
    void bail(new ReleaseError(`收到 ${signal}，发布被中断`), 130);
  });
}
process.on("uncaughtException", (error) => {
  void bail(error, 1);
});

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    printUsage();
    return;
  }
  const result = await releaseRun({ options, env });
  process.exitCode = result.exitCode;
}

main().catch((error) => {
  void bail(error, 1);
});
