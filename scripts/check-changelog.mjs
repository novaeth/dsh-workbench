import { readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_FILE = resolve(ROOT, 'packages', 'docs', 'site', 'desktop', 'views', 'changelog.md');
const HEADING = /^##[ \t]+v?(\S+)[ \t]*$/;
const SECTION = /^##[ \t]/;
const SUB = /^### /;

const FORMAT_FROM = [1, 5, 0];
const SECTIONS = ['### ⚠ 破坏性变更', '### 要做什么', '### ✨ 新增', '### ⚡ 改进', '### 🐛 修复', '### 界面预览', '### 📦 产物'];
const LIMITS = {
  lines: 40,
  total: 10,
  breaking: 3,
  action: 2,
  normal: 3,
  lead: 45,
  bulletLines: 3,
  bulletChars: 140,
  codeBullet: 2,
  codeBreaking: 3,
  codeTotal: 9,
  figureLines: 12,
  figureCols: 72,
};
const NOOP = /不用|无需|不需要|不必|照常|照旧/;
const FORBIDDEN = [
  ['packages/', '不写仓库路径'],
  ['src/', '不写仓库路径'],
  ['docs/', '不写仓库路径'],
  ['pnpm', '不写命令'],
  ['门禁', '不写内部词'],
  ['契约', '不写内部词'],
  ['投影', '不写内部词'],
  ['宿主', '不写内部词'],
  ['判据', '不写内部词'],
  ['这一版', '写「当前版本」或直接删掉指代'],
  ['本版', '写「当前版本」'],
  ['全绿', '不写检查结果'],
  ['20/20', '不写检查结果'],
];

function parse(args) {
  const options = { help: false, version: undefined, file: undefined, format: false };
  for (let index = 0; index < args.length; index += 1) {
    const [flag, inline] = args[index].split('=');
    const value = () => (inline !== undefined ? inline : (args[++index] ?? ''));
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
  }
  return options;
}

function versionOf(value) {
  return String(value ?? '')
    .trim()
    .replace(/^v/, '');
}

function manifestVersion() {
  try {
    return versionOf(JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')).version);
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

function rowsOf(text) {
  return text.replace(/\r\n?/g, '\n').split('\n');
}

function sectionsOf(text) {
  const rows = rowsOf(text);
  const out = [];
  for (let index = 0; index < rows.length; index += 1) {
    const match = HEADING.exec(rows[index]);
    if (match === null) continue;
    let end = rows.length;
    for (let next = index + 1; next < rows.length; next += 1) {
      if (SECTION.test(rows[next])) {
        end = next;
        break;
      }
    }
    out.push({ version: versionOf(match[1]), line: index + 1, rows: rows.slice(index + 1, end) });
  }
  return out;
}

function sectionOf(text, wanted) {
  const rows = rowsOf(text);
  const start = rows.findIndex((row) => {
    const match = HEADING.exec(row);
    return match !== null && versionOf(match[1]) === wanted;
  });
  if (start === -1) return undefined;
  let end = rows.length;
  for (let index = start + 1; index < rows.length; index += 1) {
    if (SECTION.test(rows[index])) {
      end = index;
      break;
    }
  }
  return rows.slice(start + 1, end);
}

function hasContent(rows) {
  return rows.some((row) => {
    const text = row.trim();
    return text !== '' && !text.startsWith('#') && !text.startsWith('<!--') && !/^\x60[^\x60]*\x60$/.test(text);
  });
}

function tupleOf(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(version);
  return match === null ? null : [Number(match[1]), Number(match[2]), Number(match[3])];
}

function atLeast(version, floor) {
  const tuple = tupleOf(version);
  if (tuple === null) return false;
  for (let index = 0; index < 3; index += 1) {
    if (tuple[index] !== floor[index]) return tuple[index] > floor[index];
  }
  return true;
}

function formatOf(rows, headingLine) {
  const problems = [];
  const add = (index, message) => {
    const at = headingLine + 1 + Math.max(0, Math.min(index, Math.max(0, rows.length - 1)));
    problems.push({ line: at, message });
  };

  const inFence = rows.map(() => false);
  const fences = [];
  let fence = null;
  rows.forEach((row, index) => {
    if (row.trim().startsWith('\x60\x60\x60')) {
      if (fence === null) {
        fence = { start: index, lines: [] };
      } else {
        fences.push({ start: fence.start, lines: fence.lines });
        fence = null;
      }
      inFence[index] = true;
      return;
    }
    if (fence !== null) {
      inFence[index] = true;
      fence.lines.push(row);
    }
  });
  if (fence !== null) add(fence.start, '代码块没有闭合');
  if (fences.length > 1) add(fences[1].start, '每节最多 1 张 ASCII 图');
  fences.forEach((one) => {
    if (one.lines.length > LIMITS.figureLines) {
      add(one.start, 'ASCII 图 ' + String(one.lines.length) + ' 行，超过 ' + String(LIMITS.figureLines) + ' 行');
    }
    one.lines.forEach((line, index) => {
      const width = [...line].length;
      if (width > LIMITS.figureCols) {
        add(one.start + 1 + index, 'ASCII 一行 ' + String(width) + ' 列，超过 ' + String(LIMITS.figureCols) + ' 列');
      }
    });
  });

  const visible = rows.map((row, index) => index).filter((index) => !inFence[index] && rows[index].trim() !== '');
  if (visible.length === 0) {
    add(0, '这一节是空的');
    return problems;
  }
  if (visible.length > LIMITS.lines) {
    add(visible[LIMITS.lines], '这一节 ' + String(visible.length) + ' 行，超过 ' + String(LIMITS.lines) + ' 行');
  }

  const first = visible[0];
  if (!/^\x60\d{4}-\d{2}-\d{2}\x60$/.test(rows[first].trim())) {
    add(first, '标题下面先写日期，格式是反引号包住的 YYYY-MM-DD');
  }

  const headings = rows
    .map((row, index) => (SUB.test(row) && !inFence[index] ? index : -1))
    .filter((index) => index >= 0);
  const subHeading = rows.findIndex((row, index) => !inFence[index] && /^#### /.test(row));
  if (subHeading >= 0) add(subHeading, '更新日志不写子分类');

  const firstHeading = headings.length === 0 ? rows.length : headings[0];
  const leadRows = visible.filter((index) => index > first && index < firstHeading);
  if (leadRows.length === 0) {
    add(first, '日期下面写一句话');
  } else {
    const bullet = leadRows.find((index) => rows[index].trim().startsWith('- '));
    if (bullet !== undefined) add(bullet, '第一个分类之前不能写条目');
    const text = leadRows.map((index) => rows[index].trim()).join('');
    if ([...text].length > LIMITS.lead) {
      add(leadRows[0], '首句 ' + String([...text].length) + ' 字，超过 ' + String(LIMITS.lead) + ' 字');
    }
    if (text.includes('\x60')) add(leadRows[0], '首句不写代码标识');
  }

  let lastSlot = -1;
  headings.forEach((index) => {
    const text = rows[index].trim();
    const slot = SECTIONS.indexOf(text);
    if (slot < 0) {
      add(index, '不认识的分类「' + text + '」，只能用：' + SECTIONS.join(' / '));
      return;
    }
    if (slot <= lastSlot) {
      add(index, '分类顺序不对：「' + text + '」应排在前面');
      return;
    }
    lastSlot = slot;
  });

  const groups = new Map();
  headings.forEach((index, at) => {
    const next = headings[at + 1] ?? rows.length;
    const text = rows[index].trim();
    const body = visible.filter((one) => one > index && one < next);
    if (!groups.has(text)) groups.set(text, { index, body });
  });

  const blocksOf = (body) => {
    const out = [];
    let current = null;
    body.forEach((index) => {
      if (rows[index].trim().startsWith('- ')) {
        if (current !== null) out.push(current);
        current = [index];
        return;
      }
      if (current !== null) current.push(index);
      else out.push([index]);
    });
    if (current !== null) out.push(current);
    return out;
  };

  let total = 0;
  let code = 0;
  const product = /\[@dsh-workbench\/core@[^\]]+\]\(https:\/\/www\.npmjs\.com\/package\/@dsh-workbench\/core\/v\/[^)]+\)/;

  SECTIONS.forEach((name) => {
    const entry = groups.get(name);
    if (entry === undefined) return;
    const blocks = blocksOf(entry.body);
    if (name === '### 📦 产物') {
      if (blocks.length !== 1) add(entry.index, '产物只写一条链接');
      const text = blocks.map((block) => block.map((one) => rows[one].trim()).join(' ')).join(' ');
      if (!product.test(text)) {
        add(entry.index, '产物写成 [@dsh-workbench/core@X.Y.Z](https://www.npmjs.com/package/@dsh-workbench/core/v/X.Y.Z)');
      }
      return;
    }
    const cap = name === SECTIONS[0] ? LIMITS.breaking : name === SECTIONS[1] ? LIMITS.action : LIMITS.normal;
    if (blocks.length > cap) add(entry.index, '「' + name.slice(4) + '」最多 ' + String(cap) + ' 条');
    total += blocks.length;
    blocks.forEach((block) => {
      const text = block.map((one) => rows[one].trim()).join(' ');
      if (block.length > LIMITS.bulletLines) {
        add(block[0], '这一条 ' + String(block.length) + ' 行，超过 ' + String(LIMITS.bulletLines) + ' 行');
      }
      if ([...text].length > LIMITS.bulletChars) {
        add(block[0], '这一条 ' + String([...text].length) + ' 字，超过 ' + String(LIMITS.bulletChars) + ' 字');
      }
      if (!/^- \*\*[^*]+\*\*：/.test(text)) add(block[0], '条目写成「- **对象**：一句话」');
      const spans = text.match(/\x60[^\x60]*\x60/g) ?? [];
      const codeCap = name === SECTIONS[0] ? LIMITS.codeBreaking : LIMITS.codeBullet;
      if (spans.length > codeCap) {
        add(block[0], '代码标识 ' + String(spans.length) + ' 个，超过 ' + String(codeCap) + ' 个');
      }
      code += spans.length;
      if (name === '### 要做什么' && NOOP.test(text)) add(block[0], '空动作：没有要做的事就整节省略');
    });
  });

  if (total === 0) add(first, '这一节没有条目');
  if (total > LIMITS.total) add(first, '条目 ' + String(total) + ' 条，超过 ' + String(LIMITS.total) + ' 条');
  if (code > LIMITS.codeTotal) add(first, '代码标识 ' + String(code) + ' 个，超过 ' + String(LIMITS.codeTotal) + ' 个');

  visible.forEach((index) => {
    const text = rows[index].trim();
    FORBIDDEN.forEach(([token, message]) => {
      if (text.includes(token)) add(index, '不写「' + token + '」：' + message);
    });
    if (text.startsWith('|') || text === '---') add(index, '更新日志不写表格与分隔线');
  });

  return problems;
}

function runFormat(file) {
  const text = textOf(file);
  const shown = shownOf(file);
  const from = 'v' + FORMAT_FROM.join('.');
  if (text === undefined) {
    console.error('✖ 找不到更新日志：' + shown);
    return 1;
  }
  const sections = sectionsOf(text).filter((one) => atLeast(one.version, FORMAT_FROM));
  if (sections.length === 0) {
    console.error('✖ 更新日志里没有 ' + from + ' 及以后的节：' + shown);
    return 1;
  }
  let count = 0;
  sections.forEach((one) => {
    formatOf(one.rows, one.line).forEach((problem) => {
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
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
    console.error('✖ 版本号要写成 x.y.z（预发布可带 -beta.1 这类后缀），收到「' + version + '」');
    return 2;
  }
  const shown = shownOf(file);
  const text = textOf(file);
  if (text === undefined) {
    console.error('✖ 找不到更新日志：' + shown);
    return 1;
  }
  const rows = sectionOf(text, version);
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
  if (!hasContent(rows)) {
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
      const status = presence(file, versionOf(options.version));
      if (status !== 0) return status;
    }
    return runFormat(file);
  }
  return presence(file, versionOf(options.version ?? manifestVersion()));
}

let code;
try {
  code = main(process.argv.slice(2));
} catch (error) {
  console.error('✖ ' + (error instanceof Error ? error.message : String(error)));
  code = 2;
}
process.exitCode = code;
