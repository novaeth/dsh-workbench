import { existsSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execaSync } from 'execa';

import { DESIGN_FILE } from '../contract/design-record.mjs';
import { isWorkbenchModule, localPackOf, publishPackProblems } from '../support/pack-files.mjs';
import { defaultExec, publishTagOf } from './release-util.mjs';

const CLI = fileURLToPath(new URL('../../bin/dsh-wb-module.mjs', import.meta.url));

function runCli(root, argv) {
  try {
    execaSync(process.execPath, [CLI, ...argv, '--cwd', root], { stdio: 'inherit' });
  } catch {
    console.error(`✖ ${argv.join(' ')} 失败 —— 清单暂不打印，请先处理上述错误`);
    process.exit(1);
  }
}

function readManifest(root) {
  return JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
}

export async function publish({ root }) {
  if (!existsSync(join(root, 'package.json'))) {
    console.error(`✖ ${root} 中没有 package.json —— 该目录不是包目录`);
    process.exit(2);
  }
  const manifest = readManifest(root);
  const isModule = isWorkbenchModule(manifest);

  if (isModule) {
    runCli(root, ['build']);
    const name = typeof manifest.name === 'string' ? manifest.name : '';
    runCli(root, name === '' ? ['check'] : ['check', '--package', name]);
    if (existsSync(join(root, DESIGN_FILE))) runCli(root, ['design', 'check']);
    else console.log('○ 没有 design.json（三张表尚未生成）—— 建议先运行 dsh-wb-module design init');
  } else {
    console.log('○ 该包不是 wb 模块包（没有 dsh.workbench.unit）—— 跳过判据，仅检查打包清单');
  }

  const packed = localPackOf(defaultExec, root);
  const paths = packed.files;
  const problems = publishPackProblems({ root, manifest, files: paths });

  if (!existsSync(join(root, 'README.md'))) {
    console.log('○ 包根目录没有 README.md —— 发布后的包在源上会显示为空白，建议补充一份');
  }

  const listed = packed.entryCount ?? paths.length;
  console.log(
    `打包清单：${listed} 个文件 · ${(packed.size / 1024).toFixed(1)} KB（解包 ${(packed.unpackedSize / 1024).toFixed(1)} KB）`,
  );
  for (const one of paths.slice(0, 12)) console.log(`  · ${one}`);
  if (listed > 12) console.log(`  … 还有 ${listed - 12} 个`);

  if (problems.length > 0) {
    console.error(`✖ 发货前清单 ${problems.length} 条未通过：`);
    for (const one of problems) console.error(`  · ${one}`);
    process.exit(1);
  }

  if (manifest.private === true) {
    console.log('✔ 清单检查通过。包为 `private: true` —— **不会**发布到任何源（DIY 模块都应如此）。');
    console.log(`  如需供他人使用：移除 private 并声明发布目标，再自行运行 \`npm publish\`（此命令不会自动发布）。`);
    return;
  }
  console.log('✔ 清单检查通过。确需发布时请自行运行（凭据在你手中）：');
  const tag = publishTagOf(manifest.version);
  console.log(
    `  npm publish${manifest.publishConfig?.registry === undefined ? '' : ` --registry ${manifest.publishConfig.registry}`}${tag === undefined ? '' : ` --tag ${tag}`}`,
  );
  console.log(`  包目录：${relative(process.cwd(), root) === '' ? '.' : relative(process.cwd(), root)}`);
}
