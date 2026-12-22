import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { BIN, PACKAGES_DIR, fillPendingDesign, linkToolchain, writeCoverageReport } from '../lib.mjs';

function withProbe(ctx, report, title, body) {
  const probe = mkdtempSync(join(PACKAGES_DIR, '.pub-'));
  const env = { ...process.env, DSH_WB_ROOT: probe };
  try {
    execFileSync(process.execPath, [BIN, 'init', 'demo', '--dir', probe, '--template', 'diy'], { stdio: 'pipe' });
    fillPendingDesign(probe);
    execFileSync(process.execPath, [BIN, 'design', 'render', '--cwd', probe], { stdio: 'pipe', env });
    execFileSync(process.execPath, [BIN, 'design', 'accept', '--cwd', probe], { stdio: 'pipe', env });
    linkToolchain(ctx.toolchain, join(probe, 'node_modules'));
    symlinkSync(join(PACKAGES_DIR, 'shared'), join(probe, 'node_modules', '@dsh-workbench', 'shared'), 'junction');
    writeCoverageReport(probe);
    body({ probe, env });
    report(title, true);
  } catch (error) {
    report(title, false, `${error.message}${error.stdout ? ` · ${String(error.stdout).trim()}` : ''}`.slice(0, 200));
  } finally {
    rmSync(probe, { recursive: true, force: true });
  }
}

export const checks = [
  {
    title: 'publish：清单绿 / files 漏了产物就红（发货前最后一道）',
    run(ctx, report) {
      const title = 'publish：清单绿 / files 漏了产物就红（发货前最后一道）';
      withProbe(ctx, report, title, ({ probe, env }) => {
        execFileSync(process.execPath, [BIN, 'publish', '--cwd', probe], { stdio: 'pipe', env });
        const manifest = JSON.parse(readFileSync(join(probe, 'package.json'), 'utf8'));
        manifest.files = manifest.files.filter((one) => one !== 'dist');
        writeFileSync(join(probe, 'package.json'), JSON.stringify(manifest, null, 2));
        let message = '';
        try {
          execFileSync(process.execPath, [BIN, 'publish', '--cwd', probe], { stdio: 'pipe', env });
        } catch (error) {
          message = `${error.stdout ?? ''}${error.stderr ?? ''}`;
        }
        const named = message.includes('exports') || message.includes('dist');
        if (!named) throw new Error(`files 少了产物居然没报：${message.trim().split('\n').slice(-3).join(' | ')}`);
      });
    },
  },
  {
    title: 'publish：files 的目录与 glob 声明按 npm pack 清单命中，额外资源可出货',
    run(ctx, report) {
      const title = 'publish：files 的目录与 glob 声明按 npm pack 清单命中，额外资源可出货';
      withProbe(ctx, report, title, ({ probe, env }) => {
        mkdirSync(join(probe, 'assets'), { recursive: true });
        writeFileSync(join(probe, 'assets', 'data.json'), '{"ok":true}\n');
        writeFileSync(join(probe, 'assets', 'note.txt'), 'note\n');
        const manifest = JSON.parse(readFileSync(join(probe, 'package.json'), 'utf8'));
        manifest.files = [...manifest.files, 'assets', 'assets/**/*.json'];
        writeFileSync(join(probe, 'package.json'), JSON.stringify(manifest, null, 2));
        const out = execFileSync(process.execPath, [BIN, 'publish', '--cwd', probe], { stdio: 'pipe', env }).toString();
        if (!out.includes('assets/data.json') || !out.includes('assets/note.txt')) {
          throw new Error(`额外资源没进清单：${out.split('\n').slice(-4).join(' | ')}`);
        }
      });
    },
  },
  {
    title: 'publish：模块包把 template* 判成泄漏（普通包才要求模板目录进 files）',
    run(ctx, report) {
      const title = 'publish：模块包把 template* 判成泄漏（普通包才要求模板目录进 files）';
      withProbe(ctx, report, title, ({ probe, env }) => {
        mkdirSync(join(probe, 'template-x'), { recursive: true });
        writeFileSync(join(probe, 'template-x', 'keep.txt'), 'x\n');
        const manifest = JSON.parse(readFileSync(join(probe, 'package.json'), 'utf8'));
        manifest.files = [...manifest.files, 'template-x'];
        writeFileSync(join(probe, 'package.json'), JSON.stringify(manifest, null, 2));
        let message = '';
        try {
          execFileSync(process.execPath, [BIN, 'publish', '--cwd', probe], { stdio: 'pipe', env });
        } catch (error) {
          message = `${error.stdout ?? ''}${error.stderr ?? ''}`;
        }
        if (!message.includes('不应发布') || !message.includes('template-x')) {
          throw new Error(`模块包带了模板目录居然没判泄漏：${message.trim().split('\n').slice(-3).join(' | ')}`);
        }
      });
    },
  },
];
