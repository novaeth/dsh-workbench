import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { BIN, PACKAGES_DIR, fillPendingDesign, linkToolchain, writeCoverageReport } from '../lib.mjs';

function runPublish(probe, env) {
  const result = spawnSync(process.execPath, [BIN, 'publish', '--cwd', probe], { encoding: 'utf8', env });
  return { ok: (result.status ?? 1) === 0, out: `${result.stdout ?? ''}${result.stderr ?? ''}` };
}

function withTempProbe(report, title, prepare, body) {
  const probe = mkdtempSync(join(PACKAGES_DIR, '.pub-'));
  const env = { ...process.env, DSH_WB_ROOT: probe };
  try {
    prepare(probe, env);
    body({ probe, env });
    report(title, true);
  } catch (error) {
    report(title, false, `${error.message}${error.stdout ? ` · ${String(error.stdout).trim()}` : ''}`.slice(0, 200));
  } finally {
    rmSync(probe, { recursive: true, force: true });
  }
}

function prepareModule(ctx) {
  return (probe, env) => {
    execFileSync(process.execPath, [BIN, 'init', 'demo', '--dir', probe, '--template', 'diy'], { stdio: 'pipe' });
    fillPendingDesign(probe);
    execFileSync(process.execPath, [BIN, 'design', 'render', '--cwd', probe], { stdio: 'pipe', env });
    execFileSync(process.execPath, [BIN, 'design', 'accept', '--cwd', probe], { stdio: 'pipe', env });
    linkToolchain(ctx.toolchain, join(probe, 'node_modules'));
    const sharedLink = join(probe, 'node_modules', '@dsh-workbench', 'shared');
    if (!existsSync(sharedLink)) symlinkSync(join(PACKAGES_DIR, 'shared'), sharedLink, 'junction');
    writeCoverageReport(probe);
  };
}

function preparePlain(probe) {
  writeFileSync(
    join(probe, 'package.json'),
    JSON.stringify({ name: '@demo/plain', version: '0.1.0', private: true, files: [] }, null, 2),
  );
  mkdirSync(join(probe, 'template-a'), { recursive: true });
  writeFileSync(join(probe, 'template-a', 'keep.txt'), 'x\n');
}

function editManifest(probe, edit) {
  const manifest = JSON.parse(readFileSync(join(probe, 'package.json'), 'utf8'));
  edit(manifest);
  writeFileSync(join(probe, 'package.json'), JSON.stringify(manifest, null, 2));
}

function publishWithExtra(probe, env, { files, entries }) {
  for (const [rel, content] of Object.entries(entries)) {
    mkdirSync(dirname(join(probe, rel)), { recursive: true });
    writeFileSync(join(probe, rel), content);
  }
  editManifest(probe, (manifest) => {
    manifest.files = [...manifest.files, ...files];
  });
  return runPublish(probe, env);
}

function outputTail(text, count = 3) {
  return String(text).trim().split('\n').slice(-count).join(' | ');
}

function publishCase(title, body, prepare) {
  return {
    title,
    run(ctx, report) {
      withTempProbe(report, title, prepare ?? prepareModule(ctx), body);
    },
  };
}

export const checks = [
  publishCase('publish：清单绿 / files 漏了产物就红（发货前最后一道）', ({ probe, env }) => {
    if (!runPublish(probe, env).ok) throw new Error('默认模板 publish 没过');
    editManifest(probe, (manifest) => {
      manifest.files = manifest.files.filter((one) => one !== 'dist');
    });
    const failed = runPublish(probe, env);
    if (failed.ok) throw new Error('files 少了产物居然没报');
    if (!failed.out.includes('exports') && !failed.out.includes('dist')) {
      throw new Error(`files 少了产物但没说清：${outputTail(failed.out)}`);
    }
  }),
  publishCase('publish：files 的目录与 glob 声明按 npm pack 清单命中，额外资源可出货', ({ probe, env }) => {
    const result = publishWithExtra(probe, env, {
      files: ['assets', 'assets/**/*.json'],
      entries: {
        'assets/data.json': '{"ok":true}\n',
        'assets/note.txt': 'note\n',
      },
    });
    if (!result.ok) throw new Error(`额外资源没通过：${outputTail(result.out)}`);
    if (!result.out.includes('assets/data.json') || !result.out.includes('assets/note.txt')) {
      throw new Error(`额外资源没进清单：${outputTail(result.out, 4)}`);
    }
  }),
  publishCase('publish：模块包把 template* 判成泄漏（普通包才要求模板目录进 files）', ({ probe, env }) => {
    const extra = {
      files: ['template-x'],
      entries: { 'template-x/keep.txt': 'x\n' },
    };
    const result = publishWithExtra(probe, env, extra);
    if (result.ok) throw new Error('模块包带了模板目录居然没判泄漏');
    if (!result.out.includes('不应发布') || !result.out.includes('template-x')) {
      throw new Error(`模块包带了模板目录但没说清：${outputTail(result.out)}`);
    }
  }),
  publishCase('publish：files 声明了清单里没有的路径就失败并点名', ({ probe, env }) => {
    editManifest(probe, (manifest) => {
      manifest.files = [...manifest.files, 'assets/missing.txt'];
    });
    const result = runPublish(probe, env);
    if (result.ok) throw new Error('files 声明项缺失居然没报');
    if (!result.out.includes('assets/missing.txt')) {
      throw new Error(`files 声明项缺失但没说清：${outputTail(result.out)}`);
    }
  }),
  publishCase(
    'publish：普通非模块包的模板目录不在 files 里也失败',
    ({ probe, env }) => {
      const result = runPublish(probe, env);
      if (result.ok) throw new Error('普通包的模板目录没进 files 居然没报');
      if (!result.out.includes('template-a')) {
        throw new Error(`普通包模板目录未声明但没说清：${outputTail(result.out)}`);
      }
    },
    preparePlain,
  ),
];
