export const FORMAT_FROM = [1, 1, 1];

export const CATEGORIES = [
  '### ⚠ 破坏性变更',
  '### 要做什么',
  '### ✨ 新增',
  '### ⚡ 改进',
  '### 🐛 修复',
  '### 界面预览',
  '### 📦 产物',
];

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

const SUB = /^### /;
const DATE_LINE = /^\x60\d{4}-\d{2}-\d{2}\x60$/;
const PRODUCT_LINK = /\[@dsh-workbench\/core@[^\]]+\]\(https:\/\/www\.npmjs\.com\/package\/@dsh-workbench\/core\/v\/[^)]+\)/;
const BULLET_SHAPE = /^- \*\*[^*]+\*\*：/;
const CODE_SPAN = /\x60[^\x60]*\x60/g;
const NOOP = /不用|无需|不需要|不必|照常|照旧/;
const FORBIDDEN = [
  { tokens: ['packages/', 'src/', 'docs/'], message: '不写仓库路径' },
  { tokens: ['pnpm'], message: '不写命令' },
  { tokens: ['门禁', '契约', '投影', '宿主', '判据'], message: '不写内部词' },
  { tokens: ['这一版'], message: '写「当前版本」或直接删掉指代' },
  { tokens: ['本版'], message: '写「当前版本」' },
  { tokens: ['全绿', '20/20'], message: '不写检查结果' },
];

function tupleOf(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(version);
  return match === null ? null : [Number(match[1]), Number(match[2]), Number(match[3])];
}

export function atLeast(version, floor) {
  const tuple = tupleOf(version);
  if (tuple === null) return false;
  for (let index = 0; index < 3; index += 1) {
    if (tuple[index] !== floor[index]) return tuple[index] > floor[index];
  }
  return true;
}

function figureScanOf(rows) {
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
  return { inFence, fences, unclosed: fence === null ? undefined : fence.start };
}

function figureProblemsOf(scan, add) {
  if (scan.unclosed !== undefined) add(scan.unclosed, '代码块没有闭合');
  if (scan.fences.length > 1) add(scan.fences[1].start, '每节最多 1 张 ASCII 图');
  scan.fences.forEach((one) => {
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
}

function layoutOf(rows, inFence) {
  const visible = rows.map((row, index) => index).filter((index) => !inFence[index] && rows[index].trim() !== '');
  const headings = rows
    .map((row, index) => (SUB.test(row) && !inFence[index] ? index : -1))
    .filter((index) => index >= 0);
  const subheading = rows.findIndex((row, index) => !inFence[index] && /^#### /.test(row));
  return { visible, headings, subheading };
}

function shapeProblemsOf(rows, layout, add) {
  const { visible, subheading } = layout;
  if (visible.length > LIMITS.lines) {
    add(visible[LIMITS.lines], '这一节 ' + String(visible.length) + ' 行，超过 ' + String(LIMITS.lines) + ' 行');
  }
  const first = visible[0];
  if (!DATE_LINE.test(rows[first].trim())) {
    add(first, '标题下面先写日期，格式是反引号包住的 YYYY-MM-DD');
  }
  if (subheading >= 0) add(subheading, '更新日志不写子分类');
}

function leadProblemsOf(rows, layout, add) {
  const { visible, headings } = layout;
  const first = visible[0];
  const firstHeading = headings.length === 0 ? rows.length : headings[0];
  const leadRows = visible.filter((index) => index > first && index < firstHeading);
  if (leadRows.length === 0) {
    add(first, '日期下面写一句话');
    return;
  }
  const bullet = leadRows.find((index) => rows[index].trim().startsWith('- '));
  if (bullet !== undefined) add(bullet, '第一个分类之前不能写条目');
  const text = leadRows.map((index) => rows[index].trim()).join('');
  if ([...text].length > LIMITS.lead) {
    add(leadRows[0], '首句 ' + String([...text].length) + ' 字，超过 ' + String(LIMITS.lead) + ' 字');
  }
  if (text.includes('\x60')) add(leadRows[0], '首句不写代码标识');
}

function categoryProblemsOf(rows, headings, add) {
  let lastSlot = -1;
  headings.forEach((index) => {
    const text = rows[index].trim();
    const slot = CATEGORIES.indexOf(text);
    if (slot < 0) {
      add(index, '不认识的分类「' + text + '」，只能用：' + CATEGORIES.join(' / '));
      return;
    }
    if (slot <= lastSlot) {
      add(index, '分类顺序不对：「' + text + '」应排在前面');
      return;
    }
    lastSlot = slot;
  });
}

function blocksOf(rows, body) {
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
}

function groupsOf(rows, headings, visible) {
  const groups = new Map();
  headings.forEach((index, at) => {
    const next = headings[at + 1] ?? rows.length;
    const text = rows[index].trim();
    const body = visible.filter((one) => one > index && one < next);
    if (!groups.has(text)) groups.set(text, { index, body });
  });
  return groups;
}

function productProblemsOf(rows, entry, add) {
  const blocks = blocksOf(rows, entry.body);
  if (blocks.length !== 1) add(entry.index, '产物只写一条链接');
  const text = blocks.map((block) => block.map((one) => rows[one].trim()).join(' ')).join(' ');
  if (!PRODUCT_LINK.test(text)) {
    add(entry.index, '产物写成 [@dsh-workbench/core@X.Y.Z](https://www.npmjs.com/package/@dsh-workbench/core/v/X.Y.Z)');
  }
}

function bulletBlockProblemsOf(rows, name, block, add) {
  const text = block.map((one) => rows[one].trim()).join(' ');
  if (block.length > LIMITS.bulletLines) {
    add(block[0], '这一条 ' + String(block.length) + ' 行，超过 ' + String(LIMITS.bulletLines) + ' 行');
  }
  if ([...text].length > LIMITS.bulletChars) {
    add(block[0], '这一条 ' + String([...text].length) + ' 字，超过 ' + String(LIMITS.bulletChars) + ' 字');
  }
  if (!BULLET_SHAPE.test(text)) add(block[0], '条目写成「- **对象**：一句话」');
  const spans = text.match(CODE_SPAN) ?? [];
  const codeCap = name === CATEGORIES[0] ? LIMITS.codeBreaking : LIMITS.codeBullet;
  if (spans.length > codeCap) {
    add(block[0], '代码标识 ' + String(spans.length) + ' 个，超过 ' + String(codeCap) + ' 个');
  }
  if (name === '### 要做什么' && NOOP.test(text)) add(block[0], '空动作：没有要做的事就整节省略');
  return spans.length;
}

function budgetProblemsOf(rows, layout, add) {
  const groups = groupsOf(rows, layout.headings, layout.visible);
  let total = 0;
  let code = 0;
  CATEGORIES.forEach((name) => {
    const entry = groups.get(name);
    if (entry === undefined) return;
    const blocks = blocksOf(rows, entry.body);
    if (name === '### 📦 产物') {
      productProblemsOf(rows, entry, add);
      return;
    }
    const cap = name === CATEGORIES[0] ? LIMITS.breaking : name === CATEGORIES[1] ? LIMITS.action : LIMITS.normal;
    if (blocks.length > cap) add(entry.index, '「' + name.slice(4) + '」最多 ' + String(cap) + ' 条');
    total += blocks.length;
    blocks.forEach((block) => {
      code += bulletBlockProblemsOf(rows, name, block, add);
    });
  });
  const first = layout.visible[0];
  if (total === 0) add(first, '这一节没有条目');
  if (total > LIMITS.total) add(first, '条目 ' + String(total) + ' 条，超过 ' + String(LIMITS.total) + ' 条');
  if (code > LIMITS.codeTotal) add(first, '代码标识 ' + String(code) + ' 个，超过 ' + String(LIMITS.codeTotal) + ' 个');
}

function wordingProblemsOf(rows, visible, add) {
  visible.forEach((index) => {
    const text = rows[index].trim();
    FORBIDDEN.forEach((rule) => {
      rule.tokens
        .filter((token) => text.includes(token))
        .forEach((token) => add(index, '不写「' + token + '」：' + rule.message));
    });
    if (text.startsWith('|') || text === '---') add(index, '更新日志不写表格与分隔线');
  });
}

export function formatProblemsOf(rows, headingLine) {
  const problems = [];
  const add = (index, message) => {
    const at = headingLine + 1 + Math.max(0, Math.min(index, Math.max(0, rows.length - 1)));
    problems.push({ line: at, message });
  };
  const scan = figureScanOf(rows);
  figureProblemsOf(scan, add);
  const layout = layoutOf(rows, scan.inFence);
  if (layout.visible.length === 0) {
    add(0, '这一节是空的');
    return problems;
  }
  shapeProblemsOf(rows, layout, add);
  leadProblemsOf(rows, layout, add);
  categoryProblemsOf(rows, layout.headings, add);
  budgetProblemsOf(rows, layout, add);
  wordingProblemsOf(rows, layout.visible, add);
  return problems;
}
