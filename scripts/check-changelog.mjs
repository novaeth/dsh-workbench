import { readFileSync } from 'node:fs';
import semver from 'semver';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseFlags } from './lib/flags.mjs';
import { FORMAT_FROM, atLeast, formatProblemsOf } from './changelog-format.mjs';
import {
  changelogHasContent,
  changelogSectionRows,
  changelogSections,
  changelogVersion,
} from '../packages/shared/src/host/runtime/version/changelog-parse.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_FILE = resolve(ROOT, 'packages', 'docs', 'site', 'desktop', 'views', 'changelog.md');

function parse(args) {
  const options = { help: false, version: undefined, file: undefined, format: false };
  parseFlags(args, (flag, value) => {
    switch (flag) {
      case '-h':
      case '--help':
        options.help = true;
        break;
      case '--version':
        options.version = value();
        break;
      case '--file':
        options.file = value();
        break;
      case '--format':
        options.format = true;
        break;
      case '--':
        break;
      default:
        throw new Error('未知参数：' + flag);
    }
  });
  return options;
}

function manifestVersion() {
  try {
    return changelogVersion(JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')).version);
  } catch {
    return '';
  }
}

function today() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return String(now.getFullYear()) + '-' + month + '-' + day;
}

function textOf(file) {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return undefined;
  }
}

function shownOf(file) {
  const rel = relative(ROOT, file);
  return rel === '' || rel.startsWith('..') ? file : rel;
}

function runFormat(file) {
  const text = textOf(file);
  const shown = shownOf(file);
  const from = 'v' + FORMAT_FROM.join('.');
  if (text === undefined) {
    console.error('✖ 找不到更新日志：' + shown);
    return 1;
  }
  const sections = changelogSections(text).filter((one) => atLeast(one.version, FORMAT_FROM));
  if (sections.length === 0) {
    console.error('✖ 更新日志里没有 ' + from + ' 及以后的节：' + shown);
    return 1;
  }
  let count = 0;
  sections.forEach((one) => {
    formatProblemsOf(one.rows, one.line).forEach((problem) => {
      count += 1;
      console.error('✖ ' + shown + ':' + String(problem.line) + ' v' + one.version + '：' + problem.message);
    });
  });
  if (count > 0) {
    console.error('');
    console.error('✖ 更新日志格式：' + String(count) + ' 处不合规（' + from + ' 起）');
    return 1;
  }
  console.log('✔ 更新日志格式正确：' + shown + '（' + from + ' 起，' + String(sections.length) + ' 节）');
  return 0;
}

function usage() {
  console.log(
    [
      '',
      '用法：',
      '  node scripts/check-changelog.mjs                              检查仓库当前版本的更新日志',
      '  node scripts/check-changelog.mjs --version 1.2.10             检查指定版本',
      '  node scripts/check-changelog.mjs --format                     检查 ' + 'v' + FORMAT_FROM.join('.') + ' 起每节的格式',
      '  node scripts/check-changelog.mjs --file packages/core/CHANGELOG.md --version 1.2.10',
      '                                                                检查指定文件',
      '',
      '更新日志每节固定七类：⚠ 破坏性变更 / 要做什么 / ✨ 新增 / ⚡ 改进 / 🐛 修复 / 界面预览 / 📦 产物。',
      '写法与预算见 .agents/skills/wording/CHANGELOG.md。',
      '',
      '退出码：0 通过；1 缺这一版、这一节为空或格式不合规；2 参数不对。',
      '',
    ].join('\n'),
  );
}

function presence(file, version) {
  if (semver.valid(version) !== version) {
    console.error('✖ 版本号要写成 x.y.z（预发布可带 -beta.1 这类后缀），收到「' + version + '」');
    return 2;
  }
  const shown = shownOf(file);
  const text = textOf(file);
  if (text === undefined) {
    console.error('✖ 找不到更新日志：' + shown);
    return 1;
  }
  const rows = changelogSectionRows(text, version);
  if (rows === undefined) {
    console.error('✖ 更新日志没有 v' + version + '：' + shown);
    console.error('  更新日志随 @dsh-workbench/core 发布，发布前必须先在文件顶部加一节：');
    console.error('');
    console.error('  ## v' + version);
    console.error('');
    console.error('  \x60' + today() + '\x60');
    console.error('');
    console.error('  一句话');
    console.error('');
    console.error('  ### ✨ 新增');
    console.error('');
    console.error('  - **改动对象**：用户能看懂的一句话');
    console.error('  分类与预算见 .agents/skills/wording/CHANGELOG.md');
    return 1;
  }
  if (!changelogHasContent(rows)) {
    console.error('✖ 更新日志里 v' + version + ' 这一节是空的：' + shown);
    console.error('  标题、日期与空行不算内容；在对应标题下写改动内容，一行一条');
    return 1;
  }
  console.log('✔ 更新日志有 v' + version + '：' + shown);
  return 0;
}

function main(args) {
  const options = parse(args);
  if (options.help) {
    usage();
    return 0;
  }
  const file = resolve(process.cwd(), options.file ?? DEFAULT_FILE);
  if (options.format) {
    if (options.version !== undefined) {
      const status = presence(file, changelogVersion(options.version));
      if (status !== 0) return status;
    }
    return runFormat(file);
  }
  return presence(file, changelogVersion(options.version ?? manifestVersion()));
}

let code;
try {
  code = main(process.argv.slice(2));
} catch (error) {
  console.error('✖ ' + (error instanceof Error ? error.message : String(error)));
  code = 2;
}
process.exitCode = code;
