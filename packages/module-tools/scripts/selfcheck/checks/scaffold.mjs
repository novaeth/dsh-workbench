import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';

import { CHECKS } from '../../../src/check.mjs';
import { BIN, PACKAGES_DIR, WORKBENCH_API_VERSION, fillPendingDesign, linkToolchain, read } from '../lib.mjs';

const SCAFFOLD_TITLE = `init 生成的骨架：${Object.keys(CHECKS).length} 条判据 + build / typecheck / test / selfcheck 全绿；design.json 开箱是「（待填）」（填好才绿）`;
const LEFTOVER_TITLE = '探针清理干净（packages/ 下没有 .init-* 残留）';

export const checks = [
  {
    title: SCAFFOLD_TITLE,
    run(ctx, report) {

      const runScaffold = (template) => {

        const scaffold = mkdtempSync(join(PACKAGES_DIR, '.init-'));
        const scaffoldModules = join(scaffold, 'node_modules');

        const env = {
          ...process.env,
          DSH_WB_ROOT: scaffold,
          npm_config_verify_deps_before_run: 'false',
        };
        try {
          execFileSync(process.execPath, [BIN, 'init', 'demo', '--dir', scaffold, '--template', template], {
            stdio: 'pipe',
          });
          if (readdirSync(scaffold).some((name) => name.endsWith('.tpl'))) {
            throw new Error('init 留下了 .tpl 原件');
          }
          const ignore = read(join(scaffold, '.gitignore')).split('\n');
          for (const line of ['node_modules/', 'dist/', 'client.js', 'coverage/']) {
            if (!ignore.includes(line)) throw new Error(`init 生成的 .gitignore 缺 ${line}（对照模板 .gitignore.tpl）`);
          }
          linkToolchain(ctx.toolchain, scaffoldModules);

          const linkIfMissing = (target, path) => {
            if (!existsSync(path)) symlinkSync(target, path, 'junction');
          };
          linkIfMissing(join(PACKAGES_DIR, 'shared'), join(scaffoldModules, '@dsh-workbench', 'shared'));

          mkdirSync(join(scaffoldModules, '@deepseek-ai'), { recursive: true });
          linkIfMissing(
            join(PACKAGES_DIR, 'shared', 'node_modules', '@deepseek-ai', 'dsh-client-ui-primitives'),
            join(scaffoldModules, '@deepseek-ai', 'dsh-client-ui-primitives'),
          );

          execFileSync(process.execPath, [BIN, 'build', '--cwd', scaffold], { stdio: 'pipe', env });
          const generated = read(join(scaffold, 'client.js'));
          if (
            !generated.includes('window.__ModuleLoader__.load({') ||
            !generated.includes('"@dsh-workbench/module-demo"')
          ) {
            throw new Error('init 生成的骨架构建出来的 client.js 不像模块产物');
          }

          for (const script of ['typecheck', 'test']) {
            execFileSync('pnpm', ['--config.verify-deps-before-run=false', 'run', '--silent', script], {
              cwd: scaffold,
              stdio: 'pipe',
              env,
            });
          }

          execFileSync(process.execPath, [BIN, 'check', '--cwd', scaffold], { stdio: 'pipe', env });

          if (template === 'diy') {
            let designFailure;
            try {
              execFileSync(process.execPath, [BIN, 'design', 'check', '--cwd', scaffold], { stdio: 'pipe', env });
            } catch (error) {
              designFailure = `${error.stdout ?? ''}${error.stderr ?? ''}`;
            }
            if (designFailure === undefined) {
              throw new Error('diy 模板的 design.json 没打「（待填）」哨兵：init 完 design check 就绿了');
            }
            if (!designFailure.includes('还空着')) {
              throw new Error(`diy 的 design check 没报「还空着」：${designFailure.trim().split('\n').slice(-2).join(' | ')}`);
            }
            fillPendingDesign(scaffold);
            execFileSync(process.execPath, [BIN, 'design', 'render', '--cwd', scaffold], { stdio: 'pipe', env });
          }

          for (const script of ['selfcheck']) {
            execFileSync('pnpm', ['--config.verify-deps-before-run=false', 'run', '--silent', script], {
              cwd: scaffold,
              stdio: 'pipe',
              env,
            });
          }
        } finally {

          rmSync(scaffold, { recursive: true, force: true });
        }
      };

      let scaffoldFailure;
      for (const template of ['diy']) {
        try {
          runScaffold(template);
        } catch (error) {
          const detail = `${error.stdout ?? ''}${error.stderr ?? ''}`
            .trim()
            .split('\n')
            .slice(-6)
            .join('\n  ');
          scaffoldFailure = `模板 ${template}：${error.message}${detail === '' ? '' : `\n  ${detail}`}`;
          break;
        }
      }

      report(SCAFFOLD_TITLE, scaffoldFailure === undefined, scaffoldFailure ?? '');
    },
  },
  {
    title: LEFTOVER_TITLE,
    shardExcluded: true,
    run(_ctx, report) {

      const leftovers = readdirSync(PACKAGES_DIR).filter((name) => name.startsWith('.init-'));
      report(
        LEFTOVER_TITLE,
        leftovers.length === 0,
        leftovers.length === 0
          ? ''
          : `packages/${leftovers.join('、packages/')}（手动删掉它们再跑；它们会被当成真的模块包参与后面的每一条判据）`,
      );
    },
  },
  {
    title: '模板的协议版本由 shared 契约插值，不写死数字',
    shardExcluded: true,
    run(_ctx, report) {
      const template = read(join(PACKAGES_DIR, 'module-tools', 'template-diy', 'package.json.tpl'));
      const init = read(join(PACKAGES_DIR, 'module-tools', 'src', 'init.mjs'));
      const placed = template.includes('"apiVersion": "__API_VERSION__",');
      const wired =
        init.includes('.replace(/"__API_VERSION__"/g, String(WORKBENCH_API_VERSION))') &&
        init.includes('WORKBENCH_API_VERSION');
      report(
        '模板的协议版本由 shared 契约插值，不写死数字',
        placed && wired,
        placed && wired ? `当前协议 v${WORKBENCH_API_VERSION}` : '模板里又写死了 apiVersion，或 init 没接上 WORKBENCH_API_VERSION',
      );
    },
  },
  {
    title: '模板与样例脚本的服务名取契约，不写字面量',
    run(_ctx, report) {
      const files = [
        join(PACKAGES_DIR, 'module-tools', 'template-diy', 'scripts', 'smoke.mjs.tpl'),
        join(PACKAGES_DIR, 'module-hello', 'scripts', 'smoke.mjs'),
      ];
      const bad = files.filter((file) => read(file).includes('workbenchUnits'));
      report(
        '模板与样例脚本的服务名取契约，不写字面量',
        bad.length === 0,
        bad.length === 0 ? '' : `这些脚本仍写死 workbenchUnits：${bad.map((file) => file.replace(`${PACKAGES_DIR}/`, '')).join('、')}`,
      );
    },
  },
];
