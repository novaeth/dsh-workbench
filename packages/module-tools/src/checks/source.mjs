import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { moduleSourceFilesOf, posixRelativeOf, sourceFilesOf } from '../support/files.mjs';
import { commentViolationsOf } from '../support/comments.mjs';
import { reachableFrom, sourceFactsOf } from '../support/source-facts.mjs';
import { scopedModulePackages } from '../support/scope.mjs';
import { isSeedSpecifier } from '../build/seed.mjs';
import { LIB_CAPABILITIES } from '@dsh-workbench/shared/host-internal/supply';
import { resultOf } from '../support/result.mjs';
import { moduleSpecifierOf } from '../support/module-specifier.mjs';

const SHARED_SPECIFIERS = new Set(['@dsh-workbench/shared', '@dsh-workbench/shared/host']);

const SIDE_TEXT = {
  client: '客户端侧可达',
  host: '宿主侧可达',
  both: '两个入口都到得了',
  orphan: '两个入口都到不了（可能是死代码）',
};

const COMMENT_EXT = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.css']);

function codeFiles(dir) {
  return sourceFilesOf(dir, { extensions: COMMENT_EXT, skipDirs: ['node_modules', 'dist'] });
}

function sharedProblem(name, rel, specifier, side, dynamic) {
  const what = dynamic ? `动态 import 了 ${specifier}` : `从 ${specifier} 取了运行值`;
  if (specifier === '@dsh-workbench/shared') {
    const fix =
      side === 'host'
        ? '宿主侧改从 @dsh-workbench/shared/host 引'
        : side === 'client'
          ? '浏览器侧改从 kit（@dsh-workbench/core/client）引入；kit 中没有的，先确认是否需要补充进 kit'
          : side === 'both'
            ? '这个文件两个入口都到得了：宿主侧需要的通过 /host 引入，浏览器侧需要的通过 kit 引入 —— 两边的运行值混在一个文件里就拆分'
            : '这个文件两个入口都到不了（可能是死代码），无法证明它属于哪一侧；请移入实际所属的面后再引用';
    return (
      `${name}: ${rel} 里${what} —— 根入口是浏览器 barrel` +
      `（组件 + 它们自己的样式），两侧都不该从这里取运行值：浏览器侧会打进第二份实例、宿主侧会让 ` +
      `dist/host.js 在 Node 里无法 import（实际验证：会一路加载到 dsh 的浏览器组件）。${fix}。` +
      `只取类型就写 \`import type\`（编译期擦除、两侧都行）`
    );
  }
  if (side === 'host') return undefined;
  return (
    `${name}: ${rel} 里${what} —— 宿主入口里有 node:crypto / node:fs，` +
    `只有宿主侧能引用（这个文件${SIDE_TEXT[side]}）；浏览器产物无法包含它。` +
    `浏览器侧需要的纯函数通过 kit（@dsh-workbench/core/client）获取，或自行实现一个；只取类型就写 \`import type\``
  );
}

function hasPlatformPackage(manifest) {
  const names = Object.keys({ ...(manifest.dependencies ?? {}), ...(manifest.devDependencies ?? {}) });
  return names.some((name) => /(^|\/)platform-/.test(name));
}

export const title = '模块源码边界与零注释';

export async function run(options = {}) {
  const modulePackages = scopedModulePackages(options);
  const problems = [];
  let scanned = 0;
  let seedUsers = 0;

  for (const pkg of modulePackages) {
    const name = pkg.manifest.name;
    const unit = pkg.manifest.dsh.workbench.unit;
    const workbenchFaces = pkg.manifest.dsh.workbenchFaces ?? {};
    const srcDir = join(pkg.dir, 'src');
    const viaPlatform = hasPlatformPackage(pkg.manifest);

    for (const file of codeFiles(srcDir)) {
      const rel = posixRelativeOf(pkg.dir, file);
      const text = readFileSync(file, 'utf8');
      for (const line of commentViolationsOf(text, { css: file.endsWith('.css') })) {
        problems.push(
          `${name}: ${rel}:${line} 有注释 —— 模块源码零注释（用户说明写 README.md，作者说明写 DEVELOPING.md 或 spec；eslint / ts / vitest 指令注释除外）`,
        );
      }
    }

    if (viaPlatform && existsSync(join(srcDir, 'platforms'))) {
      problems.push(
        `${name}: 已经改用平台包，src/platforms/ 不要再保留一份 —— 平台知识存在两处，修改平台需要改两处`,
      );
    }

    const hostReach =
      workbenchFaces.host === undefined ? new Set() : reachableFrom(pkg.dir, unit, workbenchFaces.host);
    const clientReach =
      workbenchFaces.client === undefined ? new Set() : reachableFrom(pkg.dir, unit, workbenchFaces.client);
    const sideOf = (file) => {
      const host = hostReach.has(file);
      const client = clientReach.has(file);
      if (host && client) return 'both';
      if (host) return 'host';
      if (client) return 'client';
      return 'orphan';
    };

    for (const file of moduleSourceFilesOf(pkg.dir)) {
      scanned += 1;
      const rel = posixRelativeOf(pkg.dir, file);
      const text = readFileSync(file, 'utf8');
      const facts = sourceFactsOf(text, file);

      for (const one of facts.imports) {
        if (one.specifier === '@dsh-workbench/shared/host-internal' || one.specifier.startsWith('@dsh-workbench/shared/host-internal/')) {
          problems.push(
            `${name}: ${rel} 里 import 了 ${one.specifier} —— 那是工作台实现包的内部入口；` +
              `模块只从 @dsh-workbench/shared/host 取公开契约与运行值`,
          );
          continue;
        }
        const specifier = one.specifier;

        if (specifier.startsWith('@deepseek-ai/')) {
          if (one.typeOnly) continue;
          if (isSeedSpecifier(specifier) && sideOf(file) === 'client') {
            seedUsers += 1;
            continue;
          }
          if (isSeedSpecifier(specifier)) {
            const side = sideOf(file);
            const why =
              side === 'both'
                ? '这个文件**两个入口都到得了** —— 它会被拖进宿主产物'
                : side === 'orphan'
                  ? '这个文件两个入口都到不了（可能是死代码），无法证明它仅在客户端侧'
                  : '这个文件在宿主侧可达';
            problems.push(
              `${name}: ${rel} 里 import 了 ${specifier}（dsh 的浏览器包，是平台种子词）—— ${why}，` +
                `而它只在浏览器侧存在。请将其移到仅被 dsh.workbenchFaces.client 可达的文件中`,
            );
            continue;
          }
          problems.push(
            `${name}: ${rel} 里 import 了 ${specifier} —— 它不是平台种子词，模块表里没有它，` +
              `浏览器侧需要使用 dsh 的组件时，只能 import 种子词中的那几个；其余平台契约按需自行声明`,
          );
          continue;
        }
        const classification = moduleSpecifierOf(specifier, { unit });
        if (classification.kind === 'app') {
          problems.push(
            `${name}: ${rel} 里 import 了 ${specifier} —— 模块不得访问工作台的入口层，只能通过 kit 与 mount(deps)`,
          );
          continue;
        }
        if (classification.kind === 'other-module') {
          problems.push(
            `${name}: ${rel} 里 import 了 ${specifier} —— 模块之间不得互相 import（另一个模块未安装就没有这份源码）`,
          );
          continue;
        }
        if (classification.kind === 'platform' && viaPlatform) {
          problems.push(
            `${name}: ${rel} 里 import 了 ${specifier} —— 这个模块已经改用平台包了，平台知识通过包名` +
              `（例如 @acme-dsh-workbench/platform），不得再使用 @/platforms/*`,
          );
        } else if (
          classification.kind === 'platform' &&
          !existsSync(join(srcDir, 'platforms', `${classification.path}.ts`))
        ) {
          problems.push(
            `${name}: ${rel} 里 import 了 ${specifier}，但本包 src/platforms/${classification.path}.ts 不存在 —— ` +
              `平台知识要么放在自己包中的 src/platforms/，要么完全使用平台包，两条路径只能选择一条`,
          );
        }
      }

      for (const one of facts.imports) {
        if (!SHARED_SPECIFIERS.has(one.specifier)) continue;
        if (one.form === 'dynamic') {
          const problem = sharedProblem(name, rel, one.specifier, sideOf(file), true);
          if (problem !== undefined) problems.push(problem);
          continue;
        }
        if (one.form === 'side-effect' || one.typeOnly) continue;
        const problem = sharedProblem(name, rel, one.specifier, sideOf(file), false);
        if (problem !== undefined) problems.push(problem);
      }

      for (const entry of LIB_CAPABILITIES) {
        if (facts.imports.some((one) => !one.typeOnly && one.specifier === entry.preferred)) continue;
        if (!entry.pattern.test(text)) continue;
        const line = text.split('\n').findIndex((one) => entry.pattern.test(one)) + 1;
        problems.push(
          `${name}: ${rel}:${String(line < 1 ? 1 : line)} 手写了 ${entry.capability} —— ${entry.why}` +
            `（首选 ${entry.preferred}；import 它，或把这件事交给工作台）`,
        );
      }
    }
  }

  return resultOf(problems, modulePackages.length === 0, {
    skip: '没有模块包（没有声明 dsh.workbench 的包）—— 没有源码需要检查边界',
    pass:
      `${scanned} 个源文件 · 不进入工作台 app/ · 不跨模块 · ` +
      `平台知识要么在自己包中、要么通过平台包提供（不得两者兼有）· ` +
      `dsh 的浏览器包只在客户端侧可用（${seedUsers} 处）· ` +
      `共享包根入口只取类型、/host 只在宿主侧取运行值 · 不手写进程 / 锁 / 原子写`,
  });
}
