import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { CATEGORIES, FORMAT_FROM, atLeast, formatProblemsOf } from '../../../../scripts/changelog-format.mjs';

const ROOT = resolve(fileURLToPath(new URL('../../../..', import.meta.url)));
const SCRIPT = join(ROOT, 'scripts', 'check-changelog.mjs');

const GOOD = [
  '\x602026-10-26\x60',
  '',
  '模块详情现在更好读',
  '',
  '### ✨ 新增',
  '',
  '- **模块详情**：能看说明与更新日志',
];

function problemsOf(rows, headingLine = 1) {
  return formatProblemsOf(rows, headingLine);
}

function messagesOf(rows) {
  return problemsOf(rows).map((one) => one.message);
}

describe('formatProblemsOf 基线', () => {
  it('合规的一节没有任何问题', () => {
    expect(problemsOf(GOOD)).toEqual([]);
  });

  it('空节只报一条「这一节是空的」', () => {
    expect(problemsOf(['', '  ', ''])).toEqual([{ line: 2, message: '这一节是空的' }]);
    expect(problemsOf([])).toEqual([{ line: 2, message: '这一节是空的' }]);
  });

  it('问题行号按节正文下标换算到整文件行号', () => {
    const rows = [...GOOD, '| a | b |'];
    expect(problemsOf(rows, 10)).toEqual([{ line: 10 + GOOD.length + 1, message: '更新日志不写表格与分隔线' }]);
  });

  it('分类常量与格式起点版本保持不变', () => {
    expect(CATEGORIES[0]).toBe('### ⚠ 破坏性变更');
    expect(CATEGORIES).toHaveLength(7);
    expect(FORMAT_FROM).toEqual([1, 1, 1]);
    expect(atLeast('1.1.1', FORMAT_FROM)).toBe(true);
    expect(atLeast('1.1.0', FORMAT_FROM)).toBe(false);
    expect(atLeast('1.2.0', FORMAT_FROM)).toBe(true);
    expect(atLeast('nope', FORMAT_FROM)).toBe(false);
  });
});

describe('结构规则', () => {
  it('首行必须是反引号日期', () => {
    expect(messagesOf(['2026-10-26', '', '一句话', '', '### ✨ 新增', '', '- **模块**：能力'])).toContain(
      '标题下面先写日期，格式是反引号包住的 YYYY-MM-DD',
    );
  });

  it('日期和分类之间要有一句话，不能是条目', () => {
    const missing = ['\x602026-10-26\x60', '', '### ✨ 新增', '', '- **模块**：能力'];
    expect(messagesOf(missing)).toContain('日期下面写一句话');
    const bullet = ['\x602026-10-26\x60', '', '- **模块**：能力', '', '### ✨ 新增', '', '- **模块**：能力'];
    expect(messagesOf(bullet)).toContain('第一个分类之前不能写条目');
  });

  it('首句不超长也不写代码标识', () => {
    const rows = (lead) => ['\x602026-10-26\x60', '', lead, '', '### ✨ 新增', '', '- **模块**：能力'];
    expect(messagesOf(rows('长'.repeat(46)))).toContain('首句 46 字，超过 45 字');
    expect(messagesOf(rows('改一下 \x60resolve\x60 的行为'))).toContain('首句不写代码标识');
    expect(messagesOf(rows('改一下 \x60resolve\x60 的行为')).some((one) => one.startsWith('首句 '))).toBe(false);
  });

  it('不写四级子分类', () => {
    const rows = [...GOOD, '', '#### 子分类'];
    expect(messagesOf(rows)).toContain('更新日志不写子分类');
  });

  it('这节超过 40 行会被指出', () => {
    const rows = [...GOOD];
    for (let index = 0; index < 40; index += 1) rows.push('补充');
    const hit = problemsOf(rows).find((one) => one.message.includes('行，超过 40 行'));
    expect(hit?.line).toBe(45);
  });
});

describe('分类规则', () => {
  it('只认固定七类', () => {
    const rows = ['\x602026-10-26\x60', '', '一句话', '', '### 乱写', '', '- **模块**：能力'];
    expect(messagesOf(rows).some((one) => one.startsWith('不认识的分类「### 乱写」'))).toBe(true);
  });

  it('分类必须按固定顺序出现', () => {
    const rows = [
      '\x602026-10-26\x60',
      '',
      '一句话',
      '',
      '### 🐛 修复',
      '',
      '- **模块**：修一处',
      '',
      '### ✨ 新增',
      '',
      '- **模块**：加一处',
    ];
    expect(messagesOf(rows)).toContain('分类顺序不对：「### ✨ 新增」应排在前面');
  });

  it('同一分类重复出现也算顺序不对', () => {
    const rows = [
      '\x602026-10-26\x60',
      '',
      '一句话',
      '',
      '### ✨ 新增',
      '',
      '- **模块**：加一处',
      '',
      '### ✨ 新增',
      '',
      '- **模块**：再加一处',
    ];
    expect(messagesOf(rows)).toContain('分类顺序不对：「### ✨ 新增」应排在前面');
  });
});

describe('条目规则', () => {
  it('条目写成「- **对象**：一句话」', () => {
    const rows = ['\x602026-10-26\x60', '', '一句话', '', '### ✨ 新增', '', '- 平铺条目'];
    expect(messagesOf(rows)).toContain('条目写成「- **对象**：一句话」');
  });

  it('单条不超过 3 行、140 字', () => {
    const long = ['\x602026-10-26\x60', '', '一句话', '', '### ✨ 新增', '', '- **模块**：' + '长'.repeat(140)];
    expect(messagesOf(long)).toContain('这一条 149 字，超过 140 字');
    const tall = ['\x602026-10-26\x60', '', '一句话', '', '### ✨ 新增', '', '- **模块**：一', '二', '三', '四'];
    expect(messagesOf(tall)).toContain('这一条 4 行，超过 3 行');
  });

  it('代码标识：普通分类单条 2 个，破坏性变更单条 3 个，整节 9 个', () => {
    const spans = (count) => Array.from({ length: count }, () => '\x60x\x60').join(' ');
    const normal = ['\x602026-10-26\x60', '', '一句话', '', '### ✨ 新增', '', '- **模块**：' + spans(3)];
    expect(messagesOf(normal)).toContain('代码标识 3 个，超过 2 个');
    const breaking = ['\x602026-10-26\x60', '', '一句话', '', '### ⚠ 破坏性变更', '', '- **模块**：' + spans(3)];
    expect(messagesOf(breaking).some((one) => one.includes('代码标识'))).toBe(false);
    const many = ['\x602026-10-26\x60', '', '一句话', '', '### ⚠ 破坏性变更'];
    for (let index = 0; index < 3; index += 1) many.push('', '- **模块**：' + spans(3) + '、');
    many.push('', '- **模块**：' + spans(1));
    expect(messagesOf(many)).toContain('代码标识 10 个，超过 9 个');
  });

  it('「要做什么」不写空动作', () => {
    const rows = ['\x602026-10-26\x60', '', '一句话', '', '### 要做什么', '', '- **大家**：无需操作，照常使用'];
    expect(messagesOf(rows)).toContain('空动作：没有要做的事就整节省略');
  });

  it('各分类条数上限：破坏性 3、要做什么 2、其余 3、整节 10', () => {
    const section = (name, count) => {
      const rows = ['\x602026-10-26\x60', '', '一句话', '', name];
      for (let index = 0; index < count; index += 1) rows.push('', '- **模块**：第 ' + String(index) + ' 条');
      return rows;
    };
    expect(messagesOf(section('### ⚠ 破坏性变更', 4))).toContain('「⚠ 破坏性变更」最多 3 条');
    expect(messagesOf(section('### 要做什么', 3))).toContain('「要做什么」最多 2 条');
    expect(messagesOf(section('### ⚡ 改进', 4))).toContain('「⚡ 改进」最多 3 条');
    const mixed = ['\x602026-10-26\x60', '', '一句话'];
    const names = ['### ⚠ 破坏性变更', '### 要做什么', '### ✨ 新增', '### ⚡ 改进', '### 🐛 修复'];
    for (const name of names) {
      mixed.push('', name);
      const cap = name === '### ⚠ 破坏性变更' ? 3 : name === '### 要做什么' ? 2 : 3;
      for (let index = 0; index < cap; index += 1) mixed.push('', '- **模块**：一条');
    }
    expect(messagesOf(mixed)).toContain('条目 14 条，超过 10 条');
  });

  it('没有任何条目会被指出', () => {
    const rows = ['\x602026-10-26\x60', '', '一句话', '', '### ✨ 新增'];
    expect(messagesOf(rows)).toContain('这一节没有条目');
  });
});

describe('产物规则', () => {
  const LINK = '[@dsh-workbench/core@1.2.3](https://www.npmjs.com/package/@dsh-workbench/core/v/1.2.3)';
  const product = (...body) => ['\x602026-10-26\x60', '', '一句话', '', '### 📦 产物', '', ...body];

  it('只写一条 npm 链接', () => {
    expect(messagesOf(product(LINK)).some((one) => one.includes('产物'))).toBe(false);
    expect(messagesOf(product('- **核心包**：已发布'))).toContain(
      '产物写成 [@dsh-workbench/core@X.Y.Z](https://www.npmjs.com/package/@dsh-workbench/core/v/X.Y.Z)',
    );
  });

  it('多条也算不合规', () => {
    expect(messagesOf(product(LINK, '- 另一条'))).toContain('产物只写一条链接');
  });
});

describe('ASCII 图规则', () => {
  const withFence = (lines) => [
    '\x602026-10-26\x60',
    '',
    '一句话',
    '',
    '### ✨ 新增',
    '',
    '- **面板**：多了张图',
    '',
    '\x60\x60\x60',
    ...lines,
    '\x60\x60\x60',
  ];

  it('一张图、行数与列数在上限内就通过', () => {
    expect(messagesOf(withFence(['+--+', '|  |']))).toEqual([]);
  });

  it('没闭合的代码块会被指出', () => {
    const rows = ['\x602026-10-26\x60', '', '一句话', '', '### ✨ 新增', '', '- **面板**：图', '', '\x60\x60\x60', 'x'];
    expect(messagesOf(rows)).toContain('代码块没有闭合');
  });

  it('每节最多一张图，图不超过 12 行，单行不超过 72 列', () => {
    const many = withFence(['a']);
    many.push('', '\x60\x60\x60', 'b', '\x60\x60\x60');
    expect(messagesOf(many)).toContain('每节最多 1 张 ASCII 图');
    expect(messagesOf(withFence(Array.from({ length: 13 }, () => 'x')))).toContain('ASCII 图 13 行，超过 12 行');
    expect(messagesOf(withFence(['x'.repeat(73)]))).toContain('ASCII 一行 73 列，超过 72 列');
  });
});

describe('措辞规则', () => {
  it.each([
    ['改 packages/core 里的东西', '不写「packages/」：不写仓库路径'],
    ['改 src 与 docs/ 一起', '不写「docs/」：不写仓库路径'],
    ['跑 pnpm 就行', '不写「pnpm」：不写命令'],
    ['去掉内部契约', '不写「契约」：不写内部词'],
    ['这一版很好用', '不写「这一版」：写「当前版本」或直接删掉指代'],
    ['本版最好用', '不写「本版」：写「当前版本」'],
    ['检查全绿', '不写「全绿」：不写检查结果'],
  ])('命中禁写词：%s', (text, message) => {
    const rows = ['\x602026-10-26\x60', '', '一句话', '', '### ✨ 新增', '', '- **模块**：' + text];
    expect(messagesOf(rows)).toContain(message);
  });

  it('不写表格与分隔线', () => {
    const rows = [...GOOD, '| a | b |', '---'];
    expect(messagesOf(rows).filter((one) => one === '更新日志不写表格与分隔线')).toHaveLength(2);
  });
});

describe('check-changelog 命令行', () => {
  const dirs = [];
  const makeFile = (text) => {
    const dir = mkdtempSync(join(tmpdir(), 'changelog-'));
    dirs.push(dir);
    const file = join(dir, 'CHANGELOG.md');
    writeFileSync(file, text, 'utf8');
    return file;
  };

  afterEach(() => {
    while (dirs.length > 0) rmSync(dirs.pop(), { recursive: true, force: true });
  });

  const run = (args) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd: ROOT, encoding: 'utf8' });

  it('方括号版本标题算有内容（presence 不再判缺）', () => {
    const file = makeFile('# 更新日志\n\n## [1.2.3]\n\n`2026-10-26`\n\n- 一条\n');
    const result = run(['--file', file, '--version', '1.2.3']);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('✔ 更新日志有 v1.2.3');
  });

  it('缺版与空节都返回 1 并给出提示', () => {
    const missing = makeFile('# 更新日志\n\n## v1.0.0\n\n- 一条\n');
    const absent = run(['--file', missing, '--version', '9.9.9']);
    expect(absent.status).toBe(1);
    expect(absent.stderr).toContain('✖ 更新日志没有 v9.9.9');
    const empty = makeFile('# 更新日志\n\n## v1.0.0\n\n`2026-10-26`\n\n### ✨ 新增\n');
    const blank = run(['--file', empty, '--version', '1.0.0']);
    expect(blank.status).toBe(1);
    expect(blank.stderr).toContain('✖ 更新日志里 v1.0.0 这一节是空的');
  });

  it('非法的版本号与未知参数返回 2', () => {
    const file = makeFile('# 更新日志\n');
    const bad = run(['--file', file, '--version', '1.2']);
    expect(bad.status).toBe(2);
    expect(bad.stderr).toContain('✖ 版本号要写成 x.y.z');
    const unknown = run(['--nope']);
    expect(unknown.status).toBe(2);
    expect(unknown.stderr).toContain('✖ 未知参数：--nope');
  });

  it('--format 通过时给出节数，不合规时列出问题并返回 1', () => {
    const bad = makeFile('# 更新日志\n\n## v1.2.0\n\n`2026-10-26`\n\n一句话\n\n### ✨ 新增\n\n- 平铺条目\n');
    const failed = run(['--file', bad, '--format']);
    expect(failed.status).toBe(1);
    expect(failed.stderr).toContain('条目写成「- **对象**：一句话」');
    expect(failed.stderr).toContain('✖ 更新日志格式：1 处不合规');
    const good = makeFile('# 更新日志\n\n## v1.2.0\n\n' + GOOD.join('\n') + '\n');
    const passed = run(['--file', good, '--format']);
    expect(passed.status).toBe(0);
    expect(passed.stdout).toContain('✔ 更新日志格式正确');
    expect(passed.stdout).toContain('v1.1.1 起，1 节');
  });

  it('--format 带 --version 时先查这一版是否存在', () => {
    const file = makeFile('# 更新日志\n\n## v1.2.0\n\n' + GOOD.join('\n') + '\n');
    const result = run(['--file', file, '--format', '--version', '9.9.9']);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('✖ 更新日志没有 v9.9.9');
  });

  it('--help 打印用法并返回 0', () => {
    const result = run(['--help']);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('node scripts/check-changelog.mjs --format');
  });
});
