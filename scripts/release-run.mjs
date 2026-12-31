import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import semver from "semver";
import { publishTagOf } from "../packages/module-tools/src/release/release-util.mjs";
import { createReleaseAttempt, failureOutcomeOf, needsRegistryProbeOf, Stage } from "./release-attempt.mjs";

const REGISTRY = "https://registry.npmjs.org/";
const PACKUMENT_ACCEPT = "application/vnd.npm.install-v1+json";
const MAX_PUBLISH_ATTEMPTS = 3;
const MAX_REGISTRY_ATTEMPTS = 3;
const FAILURE_PROBE = { attempts: 2, delayMs: 2000 };
const FINAL_PROBE = { attempts: 12, delayMs: 6000 };

export class ReleaseError extends Error {}

const handledAttempts = new WeakSet();

function createContext(env) {
  if (env.attempt === undefined) env.attempt = createReleaseAttempt();
  const rootDir = env.rootDir;
  const statePath = path.join(rootDir, ".release-state.json");
  return {
    env,
    rootDir,
    attempt: env.attempt,
    packagesDir: path.join(rootDir, "packages"),
    rootPackageJson: path.join(rootDir, "package.json"),
    statePath,
    stateName: path.relative(rootDir, statePath),
  };
}

function out(ctx, text) {
  ctx.env.out(text);
}

function err(ctx, text) {
  ctx.env.err(text);
}

function sleep(ctx, ms) {
  return ctx.env.sleep(ms);
}

function sh(ctx, command, args, { cwd = ctx.rootDir, capture = false, quiet = false, allowFailure = false } = {}) {
  const result = ctx.env.run(command, args, { cwd, capture, quiet });
  const output = result.output ?? "";
  const status = result.status ?? 1;
  if (!allowFailure && status !== 0) {
    throw new ReleaseError(
      `命令失败（exit ${status}）：${command} ${args.join(" ")}${output.trim() ? `\n${output.trim()}` : ""}`,
    );
  }
  return { status, output, signal: result.signal };
}

const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf-8"));
const writeJson = (file, value) => fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);

function collectPackageJsonPaths(ctx, dir = ctx.packagesDir) {
  if (!fs.existsSync(dir)) return [];
  const result = [];
  for (const entry of fs.readdirSync(dir)) {
    const full = path.join(dir, entry);
    let stat;
    try {
      stat = fs.statSync(full);
    } catch {
      continue;
    }
    if (stat.isDirectory()) {
      if (entry === "node_modules" || entry.startsWith(".")) continue;
      result.push(...collectPackageJsonPaths(ctx, full));
    } else if (entry === "package.json") {
      result.push(full);
    }
  }
  return result;
}

function listPublishablePackages(ctx) {
  return fs
    .readdirSync(ctx.packagesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
    .map((entry) => path.join(ctx.packagesDir, entry.name, "package.json"))
    .filter((jsonPath) => fs.existsSync(jsonPath))
    .map((jsonPath) => ({ jsonPath, json: readJson(jsonPath) }))
    .filter(({ json }) => Boolean(json.name) && !json.private && Boolean(json.publishConfig))
    .map(({ jsonPath, json }) => ({
      name: json.name,
      version: json.version,
      dir: path.dirname(jsonPath),
      jsonPath,
      registry: json.publishConfig.registry ?? "https://registry.npmjs.org/",
    }));
}

function syncVersions(ctx, version) {
  const changed = [];
  const rootPackageJson = readJson(ctx.rootPackageJson);
  if (rootPackageJson.version !== version) {
    rootPackageJson.version = version;
    writeJson(ctx.rootPackageJson, rootPackageJson);
    changed.push("package.json");
  }
  for (const jsonPath of collectPackageJsonPaths(ctx)) {
    const pkg = readJson(jsonPath);
    if (pkg.version === version) continue;
    pkg.version = version;
    writeJson(jsonPath, pkg);
    changed.push(pkg.name ?? path.relative(ctx.rootDir, jsonPath));
  }
  out(
    ctx,
    changed.length
      ? `   ✅ 版本号已同步为 v${version}：${changed.join("、")}`
      : `   ℹ️  所有文件已是 v${version}`,
  );
}

function saveState(ctx, state) {
  writeJson(ctx.statePath, state);
}

function loadState(ctx) {
  return fs.existsSync(ctx.statePath) ? readJson(ctx.statePath) : null;
}

function clearState(ctx) {
  if (fs.existsSync(ctx.statePath)) fs.unlinkSync(ctx.statePath);
}

function readCommittedVersion(ctx) {
  try {
    const result = sh(ctx, "git", ["show", "HEAD:package.json"], {
      capture: true,
      quiet: true,
      allowFailure: true,
    });
    return result.status === 0 ? (JSON.parse(result.output).version ?? "") : "";
  } catch {
    return "";
  }
}

async function fetchVersions(ctx, name) {
  const url = `${REGISTRY}${name.replace("/", "%2F")}`;
  let lastError;
  for (let attempt = 1; attempt <= MAX_REGISTRY_ATTEMPTS; attempt += 1) {
    try {
      const response = await ctx.env.fetch(url, { headers: { accept: PACKUMENT_ACCEPT } });
      if (response.status === 404) return {};
      if (!response.ok)
        throw new ReleaseError(`registry 查询失败：${name} → HTTP ${response.status}`);
      const packument = await response.json();
      return packument.versions ?? {};
    } catch (error) {
      lastError = error;
      if (attempt < MAX_REGISTRY_ATTEMPTS) await sleep(ctx, attempt * 1000);
    }
  }
  throw lastError;
}

async function tarballReady(ctx, tarball) {
  if (typeof tarball !== "string" || tarball === "") return false;
  const response = await ctx.env.fetch(tarball, { method: "HEAD" }).catch(() => undefined);
  if (response === undefined) return false;
  return response.ok;
}

async function inspectTarget(ctx, targetVersion) {
  const packages = listPublishablePackages(ctx);
  const versions = new Map(
    await Promise.all(packages.map(async (pkg) => [pkg.name, await fetchVersions(ctx, pkg.name)])),
  );
  const checked = await Promise.all(
    packages.map(async (pkg) => {
      const entry = versions.get(pkg.name)?.[targetVersion];
      if (entry === undefined) return { name: pkg.name, inRegistry: false, ready: false };
      return { name: pkg.name, inRegistry: true, ready: await tarballReady(ctx, entry?.dist?.tarball) };
    }),
  );
  const published = checked.filter((one) => one.ready).map((one) => one.name);
  const tarballsPending = checked.filter((one) => one.inRegistry && !one.ready).map((one) => one.name);
  return {
    packages: packages.map((pkg) => pkg.name),
    published,
    tarballsPending,
    pending: packages.filter((pkg) => !published.includes(pkg.name)).map((pkg) => pkg.name),
  };
}

async function verifyPublished(ctx, targetVersion, { attempts, delayMs }) {
  let progress = await inspectTarget(ctx, targetVersion);
  for (let attempt = 1; attempt < attempts && progress.pending.length; attempt += 1) {
    const lagging = progress.tarballsPending;
    out(
      ctx,
      lagging.length === 0
        ? `   … registry 还没同步到 v${targetVersion}（${progress.published.length}/${progress.packages.length}），${delayMs / 1000} 秒后复查`
        : `   … 元数据有了、tarball 还拉不到：${lagging.join("、")}（${progress.published.length}/${progress.packages.length} 就绪），${delayMs / 1000} 秒后复查`,
    );
    await sleep(ctx, delayMs);
    progress = await inspectTarget(ctx, targetVersion);
  }
  return progress;
}

function checkNpmLogin(ctx) {
  const whoami = sh(ctx, "npm", ["whoami", `--registry=${REGISTRY}`], {
    capture: true,
    quiet: true,
    allowFailure: true,
  });
  const user = whoami.output.trim();
  if (whoami.status === 0 && user) {
    out(ctx, `✅ npm 已登录：${user}`);
    return;
  }
  if (!/ENEEDAUTH|not logged in|401|Unauthorized/i.test(whoami.output)) {
    out(ctx, "⚠️  无法确认 npm 登录状态（可能只是本地 npm 缓存问题，也可能是未登录）：");
    out(ctx, `   ${whoami.output.trim().split("\n")[0] || whoami.output.trim()}`);
    out(ctx, "   即使未登录也不会留下半套发布：第一个包就会失败，此时本地版本号会自动回滚。");
    return;
  }
  if (!ctx.env.stdinIsTTY) {
    throw new ReleaseError(
      "npm 未登录，而这个终端不能交互登录。先执行 `npm login --registry=https://registry.npmjs.org/`，再重新运行发布",
    );
  }
  out(ctx, "⚠️  npm 未登录，启动登录流程…\n");
  const login = sh(ctx, "npm", ["login", `--registry=${REGISTRY}`], { allowFailure: true });
  if (login.status !== 0) throw new ReleaseError("npm 登录失败");
  out(ctx, "\n✅ 登录成功\n");
}

function changelogStatus(ctx, targetVersion, file) {
  const args = ["scripts/check-changelog.mjs", "--version", targetVersion, "--format"];
  if (file !== undefined) args.push("--file", file);
  return sh(ctx, "node", args, { allowFailure: true }).status;
}

function stableOf(targetVersion) {
  return semver.prerelease(targetVersion) === null;
}

function assertChangelog(ctx, targetVersion) {
  if (!stableOf(targetVersion)) {
    out(ctx, `\n📓 更新日志闸：v${targetVersion} 是预发布版，这次不查（正式版本才要求）`);
    return;
  }
  out(
    ctx,
    `\n📓 更新日志闸（强制）：v${targetVersion} 必须已经有更新日志 —— --skip-gate 无法跳过`,
  );
  if (changelogStatus(ctx, targetVersion) !== 0) {
    throw new ReleaseError(
      `v${targetVersion} 没有更新日志。先写 packages/docs/site/desktop/views/changelog.md，再重新发布。`,
    );
  }
  out(ctx, `   ✅ 更新日志已有 v${targetVersion}`);
}

function assertShippedChangelog(ctx, targetVersion, options) {
  if (!stableOf(targetVersion)) {
    out(ctx, `\n📓 更新日志随包闸：v${targetVersion} 是预发布版，这次不查（正式版本才要求）`);
    return;
  }
  const file = path.join(ctx.rootDir, "packages", "core", "CHANGELOG.md");
  out(ctx, `\n📓 更新日志随包闸：packages/core/CHANGELOG.md 必须含 v${targetVersion}`);
  if (changelogStatus(ctx, targetVersion, file) !== 0) {
    throw new ReleaseError(
      options.skipBuild
        ? `磁盘上的 packages/core/CHANGELOG.md 没有 v${targetVersion}：--skip-build 发的是现有产物，先重新构建。`
        : `构建出的 packages/core/CHANGELOG.md 没有 v${targetVersion}：更新日志源里补上这一版，再重新构建。`,
    );
  }
  out(ctx, `   ✅ 随包更新日志含 v${targetVersion}`);
}

function checkCompat(ctx) {
  out(ctx, "\n🔒 上游兼容性（pnpm run check:compat）…");
  sh(ctx, "pnpm", ["run", "check:compat"]);
}

function preflight(ctx, options, { checkDirty, targetVersion }) {
  if (checkDirty && !options.allowDirty) {
    const status = sh(ctx, "git", ["status", "--porcelain"], { capture: true, quiet: true });
    const dirty = status.output.trim();
    if (dirty) {
      throw new ReleaseError(
        `工作区有未提交的改动，发布会把它们一起提交：\n${dirty}\n请先提交或暂存；确认无碍可加 --allow-dirty。`,
      );
    }
  }
  assertChangelog(ctx, targetVersion);
  if (options.skipBuild) assertShippedChangelog(ctx, targetVersion, options);
  checkCompat(ctx);
  checkNpmLogin(ctx);
  if (options.skipGate) {
    out(ctx, "\n🔒 门禁：--skip-gate，跳过（发布不会再补跑）");
    return;
  }

  out(
    ctx,
    options.resume
      ? "\n🔒 门禁（pnpm run check）：续跑也跑一遍 —— 断了之后改过的代码必须门禁"
      : "\n🔒 门禁（pnpm run check）…",
  );
  sh(ctx, "pnpm", ["run", "check"]);
  out(ctx, "   ✅ 门禁通过（整次发布只跑这一遍）");
}

function prereleaseChannels(ctx) {
  const source = fs.readFileSync(
    path.join(ctx.rootDir, "packages", "shared", "src", "contract", "protocol", "workbench-settings.ts"),
    "utf-8",
  );
  const match = /export const PRERELEASE_CHANNELS = \[([^\]]+)\] as const;/.exec(source);
  if (match === null) throw new ReleaseError("读不到 shared 契约里的 PRERELEASE_CHANNELS");
  return [...match[1].matchAll(/'([^']+)'/g)].map((one) => one[1]);
}

function versionOptions(ctx, currentVersion) {
  const options = [];
  const seen = new Set();
  const add = (label, version) => {
    if (version === null || version === undefined || seen.has(version)) return;
    seen.add(version);
    options.push({ label, version });
  };
  const prerelease = semver.prerelease(currentVersion);
  const currentChannel = typeof prerelease?.[0] === "string" ? prerelease[0] : undefined;
  if (currentChannel === undefined) {
    for (const kind of ["patch", "minor", "major"]) {
      add(`${kind} 正式版`, semver.inc(currentVersion, kind));
    }
  } else {
    add("转为正式版", semver.inc(currentVersion, "patch"));
  }
  const declaredChannels = prereleaseChannels(ctx);
  const channels =
    currentChannel === undefined
      ? declaredChannels
      : [currentChannel, ...declaredChannels.filter((one) => one !== currentChannel)];
  for (const channel of channels) {
    const label =
      currentChannel === channel
        ? `${channel} 下一版`
        : currentChannel === undefined
          ? `${channel} patch 预发布`
          : `${channel} 同核预发布`;
    add(label, semver.inc(currentVersion, "prerelease", channel));
    add(`${channel} minor 预发布`, semver.inc(currentVersion, "preminor", channel));
    add(`${channel} major 预发布`, semver.inc(currentVersion, "premajor", channel));
  }
  return options;
}

async function askVersion(ctx, currentVersion) {
  const options = versionOptions(ctx, currentVersion);
  const labels = options.map((one) => `${one.label}（${one.version}）`);
  const { selected } = await ctx.env.prompt({
    type: "select",
    name: "selected",
    message: `选择发布版本（当前 v${currentVersion}）`,
    choices: labels.concat("custom"),
  });
  if (selected !== "custom") return options[labels.indexOf(selected)].version;
  const { version } = await ctx.env.prompt({
    type: "input",
    name: "version",
    message: "输入自定义版本号",
    initial: currentVersion,
  });
  return version;
}

function printPlan(ctx, targetVersion, inspect) {
  const names = inspect?.packages ?? listPublishablePackages(ctx).map((pkg) => pkg.name);
  out(ctx, `\n将发布 v${targetVersion}（可发布的包共 ${names.length} 个）：`);
  const tag = publishTagOf(targetVersion);
  if (tag !== undefined) {
    out(ctx, `   预发布：npm dist-tag 打到 ${tag}，latest 保持不动`);
  }
  for (const name of names) {
    const published = inspect ? inspect.published.includes(name) : false;
    out(ctx, `   ${published ? "⏭️  已在 registry，将跳过" : "📤"} ${name}`);
  }
  if (inspect?.published.length) {
    out(
      ctx,
      `\n⚠️  v${targetVersion} 已经有 ${inspect.published.length} 个包在 registry 上，本次只补发剩下的。`,
    );
  }
  const docsStep = stableOf(targetVersion) ? "部署文档站" : "跳过文档站（预发布版）";
  out(ctx, `\n流程：同步版本号 → 构建 → 彩排(dry-run) → 发布 → ${docsStep} → 提交/打 tag/推送`);
}

function build(ctx) {
  out(ctx, "\n🔨 构建所有包…");

  if ((ctx.env.getVar("WB_STAGE_DIR") ?? "") !== "") {
    out(
      ctx,
      `   ⚠️  环境里有 WB_STAGE_DIR=${ctx.env.getVar("WB_STAGE_DIR")}（那是判据内部的暂存开关）—— 发版构建忽略它，产物照常落包内。` +
        "\n      想只建到别处看看用 `cd packages/core && WB_STAGE_DIR=<目录> node scripts/build.mjs`，别带进发版。",
    );
    ctx.env.unsetVar("WB_STAGE_DIR");
  }
  ctx.env.setVar("WB_RELEASE", "1");
  try {
    sh(ctx, "pnpm", ["run", "build"]);
    ctx.attempt.markArtifactBuilt();
  } finally {
    ctx.env.unsetVar("WB_RELEASE");
  }
  assertNoFixtures(ctx);
  out(ctx, "   ✅ 构建完成");
}

function assertNoFixtures(ctx) {
  const before = shippedArtifactFingerprints(ctx);
  const { status } = sh(ctx, "node", ["scripts/check-release-artifacts.mjs", "--shipped"], {
    cwd: path.join(ctx.rootDir, "packages", "core"),
    allowFailure: true,
  });
  if (status !== 0) {
    const after = shippedArtifactFingerprints(ctx);
    const changed = [...after].filter(([rel, hash]) => before.get(rel) !== hash).map(([rel]) => rel);
    const gone = [...before.keys()].filter((rel) => !after.has(rel));
    const touched = [...changed, ...gone.map((rel) => `${rel}（消失）`)];
    if (touched.length > 0) {
      throw new ReleaseError(
        `发布构建的产物在审计之前被**别的进程重写了**（${touched.slice(0, 6).join("、")}）—— ` +
          "通常是 `pnpm run dev` 的 watcher：门禁里 `check:standalone` 会动 `src/`，它就顺手把开发产物写了回来。" +
          "**先停掉 `pnpm run dev` 再发版**（这不是「夹具漏进产物」：那种情况指纹不变、清单会指着同一批文件）。",
      );
    }
    const note = ctx.attempt.artifactBuilt
      ? ""
      : "（注意：这次是 --skip-build，审的是磁盘上**现有**产物，不是本次构建的）";
    throw new ReleaseError(
      `发布产物审计没过（逐份清单见上一屏）—— 夹具只许在开发构建里，见 内部设计记录${note}`,
    );
  }
  out(ctx, "   ✅ 出货文件集里没有夹具（M1 内容标记 / M2 夹具文件名 / M3 出货覆盖）");
}

function shippedArtifactFingerprints(ctx) {
  const root = path.join(ctx.rootDir, "packages", "core");
  const fingerprints = new Map();
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else fingerprints.set(path.relative(root, full), createHash("sha256").update(fs.readFileSync(full)).digest("hex"));
    }
  };
  for (const rel of ["client.js", "dist"]) {
    const full = path.join(root, rel);
    if (!fs.existsSync(full)) continue;
    if (fs.statSync(full).isDirectory()) walk(full);
    else fingerprints.set(rel, createHash("sha256").update(fs.readFileSync(full)).digest("hex"));
  }
  return fingerprints;
}

function publishArgs({ dryRun, targetVersion }) {
  const tag = publishTagOf(targetVersion);
  const args = [
    "-r",
    "publish",
    "--access",
    "public",
    "--no-git-checks",
    "--ignore-scripts",
    `--registry=${REGISTRY}`,
    ...(tag === undefined ? [] : [`--tag=${tag}`]),
  ];
  if (dryRun) args.push("--dry-run");
  return args;
}

function rehearse(ctx, options, targetVersion) {
  out(ctx, "\n🧪 彩排（pnpm publish --dry-run，只打包、不上传）…");
  const result = sh(ctx, "pnpm", publishArgs({ ...options, dryRun: true, targetVersion }), { allowFailure: true });
  if (result.status !== 0) {
    throw new ReleaseError(
      "彩排失败：上面的包无法正常打包/发布，修好再发（registry 上还没有任何本次改动）",
    );
  }
  out(ctx, "   ✅ 彩排通过");
}

async function publish(ctx, options, targetVersion) {
  out(ctx, "\n📤 发布（pnpm publish 会自动跳过已存在的版本）…");
  const args = publishArgs({ ...options, targetVersion });
  for (let attempt = 1; attempt <= MAX_PUBLISH_ATTEMPTS; attempt += 1) {
    const result = sh(ctx, "pnpm", args, { allowFailure: true });
    if (result.status === 0) return;
    if (result.signal) throw new ReleaseError(`发布进程被 ${result.signal} 中断`);
    const progress = await verifyPublished(ctx, targetVersion, FAILURE_PROBE);
    out(
      ctx,
      `\n⚠️  第 ${attempt} 次发布中断：registry 上已有 ${progress.published.length}/${progress.packages.length} 个包`,
    );
    if (!progress.pending.length) {
      out(ctx, "   待发布的包其实都已就位，继续后续流程");
      return;
    }
    out(ctx, `   仍缺：${progress.pending.join("、")}`);
    if (attempt < MAX_PUBLISH_ATTEMPTS) {
      out(ctx, `   ${attempt * 2} 秒后重试（已发布的包会自动跳过）…`);
      await sleep(ctx, attempt * 2000);
    }
  }
  throw new ReleaseError(`发布失败：尝试 ${MAX_PUBLISH_ATTEMPTS} 次后仍有包未发布`);
}

function deployDocs(ctx, targetVersion) {
  if (!stableOf(targetVersion)) {
    out(ctx, `\n📚 文档站：v${targetVersion} 是预发布版，这次不部署（正式版本才部署）`);
    return;
  }
  ctx.attempt.enter(Stage.DOCS);
  out(ctx, "\n📚 部署文档站（pnpm run deploy:docs）…");
  const result = sh(ctx, "pnpm", ["run", "deploy:docs"], { allowFailure: true });
  if (result.status !== 0) {
    throw new ReleaseError(
      "文档站部署失败：包已经发布，git 收尾还没做。修好后执行 pnpm run release:resume（已发布的包会自动跳过，只重试文档部署与 git 收尾）。",
    );
  }
  out(ctx, "   ✅ 文档站已部署");
}

function commitAndPush(ctx, targetVersion) {
  const message = `chore: 发布版本 v${targetVersion}`;
  const tag = `v${targetVersion}`;
  out(ctx, "\n📝 提交、推送并打 tag…");
  sh(ctx, "git", ["add", "-A"]);
  const committed = sh(ctx, "git", ["commit", "-m", message], { capture: true, allowFailure: true });
  if (committed.status !== 0) {
    if (/nothing to commit|no changes added/i.test(committed.output)) {
      out(ctx, "   ℹ️  没有需要提交的改动，跳过 commit");
    } else {
      throw new ReleaseError(`git commit 失败：\n${committed.output.trim()}`);
    }
  }
  const tagged = sh(ctx, "git", ["tag", tag], { capture: true, allowFailure: true });
  if (tagged.status !== 0) {
    if (/already exists/i.test(tagged.output)) out(ctx, `   ℹ️  tag ${tag} 已存在，跳过`);
    else throw new ReleaseError(`git tag 失败：\n${tagged.output.trim()}`);
  }
  sh(ctx, "git", ["push"]);
  sh(ctx, "git", ["push", "origin", tag]);
  out(ctx, `   ✅ 已提交、推送并打 tag ${tag}`);
}

async function finish(ctx, options, targetVersion) {
  deployDocs(ctx, targetVersion);
  ctx.attempt.enter(Stage.GIT);
  try {
    commitAndPush(ctx, targetVersion);
  } catch (error) {
    throw new ReleaseError(
      `${error instanceof Error ? error.message : String(error)}\n   包已发布，请手动完成 git 收尾（或稍后执行 pnpm run release:resume）：\n     git add -A && git commit -m "chore: 发布版本 v${targetVersion}"\n     git tag v${targetVersion} && git push && git push origin v${targetVersion}`,
    );
  }

  clearState(ctx);

  ctx.attempt.enter(Stage.DONE);
  out(ctx, `\n🎉 v${targetVersion} 发布完成！`);
}

function describeState(state) {
  const published = state.published?.length
    ? `已发布 ${state.published.length} 个包`
    : "尚未确认已发布";
  const remaining = state.remaining?.length ? `，未发布 ${state.remaining.length} 个` : "";
  return `${published}${remaining}`;
}

async function handleFailure(ctx, error) {
  const message = error instanceof Error ? error.message : String(error);
  err(ctx, `\n❌ ${message}`);

  const run = ctx.attempt.snapshot();
  const fallbackVersion = run.fromVersion || readCommittedVersion(ctx) || run.targetVersion;
  let progress = null;
  let probeFailed = false;
  if (needsRegistryProbeOf(run)) {
    try {
      progress = await verifyPublished(ctx, run.targetVersion, FINAL_PROBE);
    } catch (inspectError) {
      const detail = inspectError instanceof Error ? inspectError.message : String(inspectError);
      err(ctx, `\n⚠️  无法查询 registry 确认发布进度：${detail}`);
      probeFailed = true;
    }
  }

  const outcome = failureOutcomeOf(run, {
    message,
    fallbackVersion,
    progress,
    probeFailed,
    now: ctx.env.now ? ctx.env.now() : new Date().toISOString(),
  });

  if (outcome.kind === "untouched") {
    err(ctx, "   未改动任何文件，无需回滚。");
    return outcome;
  }

  if (outcome.kind === "unverified") {
    saveState(ctx, outcome.state);
    err(
      ctx,
      `\n保留本地版本号，现场已写入 ${ctx.stateName}。请先到 npm 上确认 v${outcome.targetVersion} 到底发出去了哪些包：`,
    );
    err(ctx, `  · 一个都没发出去 → git checkout -- . 回到 v${outcome.fallbackVersion} 后重新发布；`);
    err(ctx, "  · 发出去一部分 → 直接执行 pnpm run release:resume 把剩下的补齐。");
    return outcome;
  }

  if (outcome.kind === "rollback") {
    err(
      ctx,
      `\n⏪ registry 上没有任何 v${outcome.targetVersion} 的包，还没有半套发布，回滚本地版本号…`,
    );
    if (semver.valid(outcome.fallbackVersion)) syncVersions(ctx, outcome.fallbackVersion);
    err(ctx, `   已回到 v${outcome.fallbackVersion}，修复后重新执行：pnpm run release`);
    return outcome;
  }

  saveState(ctx, outcome.state);

  err(
    ctx,
    `\n⚠️  v${outcome.targetVersion} 已经有包进了 registry，本地版本号保持不动，现场已写入 ${ctx.stateName}`,
  );
  err(ctx, `   已发布（${outcome.published.length}）：${outcome.published.join("、")}`);
  if (outcome.pending.length) {
    err(ctx, `   未发布（${outcome.pending.length}）：${outcome.pending.join("、")}`);
  }

  if (outcome.kind === "finish-only") {
    err(ctx, "\n包其实都已经发布成功，只是收尾（文档/git）没走完。继续收尾：");
    err(ctx, "  pnpm run release:resume");
    return outcome;
  }

  err(
    ctx,
    `
继续把剩下的包补齐（pnpm publish 会跳过 registry 上已存在的版本，可安全重复执行）：
  pnpm run release:resume

要判断这次该整包修复还是换版本号，先分清改的是哪个包：
  · 只改了「未发布」列表里的包 → 修好后直接 release:resume；
  · 改了「已发布」列表里的包 → 已发布的版本无法覆盖，只能撤销该版本或换新版本号重发：
      npm unpublish <包名>@${outcome.targetVersion} --force     # 仅 72 小时内有效，不推荐
      git checkout -- . 后删掉 ${ctx.stateName}，再选一个新版本号发布`,
  );
  return outcome;
}

async function execute(ctx, options, targetVersion, fromVersion, inspect) {
  ctx.attempt.begin({ fromVersion, targetVersion });

  ctx.attempt.enter(Stage.SYNC);
  syncVersions(ctx, targetVersion);

  if (options.skipBuild) {
    out(
      ctx,
      "\n⚠️  --skip-build：跳过构建，发出去的将是磁盘上现有产物（prepack 已关，不会兜底重建）",
    );
  } else {
    ctx.attempt.enter(Stage.BUILD);
    build(ctx);
    assertShippedChangelog(ctx, targetVersion, options);
  }

  const progress = inspect ?? (await inspectTarget(ctx, targetVersion));

  if (options.dryRun) {
    if (progress.pending.length && !options.skipRehearsal) {
      ctx.attempt.enter(Stage.REHEARSAL);
      rehearse(ctx, options, targetVersion);
    }
    syncVersions(ctx, fromVersion);
    out(ctx, `\n🎉 彩排结束：没有上传任何包，本地版本号已回滚到 v${fromVersion}`);
    return;
  }

  if (!progress.pending.length) {
    out(ctx, `\nℹ️  v${targetVersion} 的所有包都已在 registry 上，跳过彩排与发布，直接收尾。`);
  } else {
    if (!options.skipRehearsal) {
      ctx.attempt.enter(Stage.REHEARSAL);
      rehearse(ctx, options, targetVersion);
    }
    ctx.attempt.enter(Stage.PUBLISH);
    await publish(ctx, options, targetVersion);
  }

  await finish(ctx, options, targetVersion);
}

async function startRelease(ctx, options) {
  const currentVersion = readJson(ctx.rootPackageJson).version;
  out(ctx, `\n🚀 当前版本 v${currentVersion}\n`);

  if (options.yes && !options.target) {
    throw new ReleaseError("--yes 需要配合 --target <版本号> 使用：非交互模式下没法选择版本类型");
  }
  const targetVersion = (options.target || (await askVersion(ctx, currentVersion))).trim();
  if (!semver.valid(targetVersion)) throw new ReleaseError(`非法版本号：${targetVersion}`);
  if (!semver.gt(targetVersion, currentVersion)) {
    throw new ReleaseError(
      `目标版本 v${targetVersion} 必须高于当前版本 v${currentVersion}；若要续跑未完成的发布请用 --resume`,
    );
  }

  preflight(ctx, options, { checkDirty: true, targetVersion });

  let inspect;
  try {
    inspect = await inspectTarget(ctx, targetVersion);
  } catch (error) {
    out(
      ctx,
      `⚠️  查询 registry 失败（${error instanceof Error ? error.message : String(error)}），按全部未发布处理`,
    );
  }
  if (inspect && !inspect.pending.length) {
    throw new ReleaseError(
      `v${targetVersion} 在 registry 上已经完整存在，无需发布；代码有更新请换一个版本号。`,
    );
  }

  printPlan(ctx, targetVersion, inspect);

  if (!options.yes) {
    const { confirmed } = await ctx.env.prompt({
      type: "confirm",
      name: "confirmed",
      message: `确认发布 v${targetVersion}？`,
      initial: true,
    });
    if (!confirmed) {
      out(ctx, "已取消。");
      return;
    }
  }

  await execute(ctx, options, targetVersion, currentVersion, inspect);
}

async function resumeRelease(ctx, options, state) {
  const targetVersion = (state?.targetVersion || readJson(ctx.rootPackageJson).version).trim();
  if (!semver.valid(targetVersion))
    throw new ReleaseError(`状态文件里的版本号非法：${targetVersion}`);
  const fromVersion = state?.fromVersion || readCommittedVersion(ctx) || targetVersion;

  ctx.attempt.resume();
  out(ctx, `\n🔄 续跑发布 v${targetVersion}`);
  if (state) {
    out(
      ctx,
      `   上次记录：${describeState(state)}${state.reason ? `；中断原因：${state.reason}` : ""}`,
    );
  }

  preflight(ctx, options, { checkDirty: false, targetVersion });

  let inspect;
  try {
    inspect = await inspectTarget(ctx, targetVersion);
    out(
      ctx,
      `   registry 实况：已发布 ${inspect.published.length}/${inspect.packages.length}${inspect.pending.length ? `，仍缺 ${inspect.pending.join("、")}` : ""}`,
    );
  } catch (error) {
    out(
      ctx,
      `   ⚠️  查询 registry 失败（${error instanceof Error ? error.message : String(error)}），交给 pnpm 自己跳过已存在的版本`,
    );
  }

  await execute(ctx, options, targetVersion, fromVersion, inspect);
}

export async function releaseFailure({ error, env, exitCode = 1 }) {
  const ctx = createContext(env);
  if (handledAttempts.has(ctx.attempt)) return { ok: false, exitCode, alreadyHandled: true };
  handledAttempts.add(ctx.attempt);
  const outcome = await handleFailure(ctx, error);
  return { ok: false, exitCode, outcome };
}

export async function releaseRun({ options, env }) {
  const ctx = createContext(env);
  try {
    const state = loadState(ctx);
    let runOptions = options;
    if (state && !options.resume) {
      const { resume } = await ctx.env.prompt({
        type: "confirm",
        name: "resume",
        message: `检测到未完成的发布 v${state.targetVersion}（${describeState(state)}）。继续这次发布？`,
        initial: true,
      });
      if (!resume) {
        out(ctx, `已取消。放弃这次发布：删除 ${ctx.stateName} 并 git checkout -- .`);
        return { ok: true, exitCode: 0, cancelled: true };
      }
      runOptions = { ...options, resume: true };
    }

    if (runOptions.resume) await resumeRelease(ctx, runOptions, state);
    else await startRelease(ctx, runOptions);
    return { ok: true, exitCode: 0 };
  } catch (error) {
    return releaseFailure({ error, env, exitCode: 1 });
  }
}
