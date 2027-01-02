import { readJsonAttempt, readJsonObject } from '@dsh-workbench/shared/host-internal/runtime';
import { messageOf } from '@dsh-workbench/shared/host-internal/guards';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import postcss from 'postcss';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { nearestTokens } from '@dsh-workbench/shared/host-internal/shell';
import { lineShellRulesIn, shellRuleHitsOf } from '../build/css-shell.mjs';
import { posixRelativeOf, sourceFilesOf } from '../support/files.mjs';
import { auditFontSizes, fontScaleNotes, fontScaleOf } from '../build/font-scale.mjs';

const BARE_ANCHOR = /(?<![\w$])(?:h\(\s*['"]a['"]|jsx\(\s*['"]a['"]|<a(?=[\s>/]))/g;

const BARE_CONTROLS = [
  { tag: 'button', what: '按钮', use: 'dsh 的 Button（variant / size），或 kit 的 SaveBar / BlockerState' },
  { tag: 'input', what: '单行输入', use: 'kit 的 TextField' },
  { tag: 'select', what: '下拉', use: 'kit 的 SelectField（搜索 / 分组 / 空态 / 加载态都自带）' },
];
const NATIVE_ONLY_INPUT = /type\s*[:=]\s*['"](?:hidden|file)['"]/;

const CONTROL_EXEMPT = new Set([]);

const FORM_LABEL_ELEMENT = /<(span|label|div)\b[^>]*className\s*=\s*(?:\{[^}]*\}|"[^"]*")[^>]*>/;
const LABEL_CLASS = /label/i;
const I18N_LABEL_KEY = /['"][^'"]*\.(?:field|label)(?:['".])/;
const FORM_CONTROL = /<(SelectField|TextField|ChoiceGroup|Input)\b/;
const FORM_LAYER = /<(FormRows?|Field)\b/;

const NOT_A_FORM = /card|list|item|issue|env|dot|sub|chip|badge|tag|tab|nav|menu/i;
const ZERO_LENGTH = /^(?:0|0px|0rem|0em|0%|none|auto)$/i;

const ACTION_AREA_CLASS = /wb-formActions/;

const BARE_FORM = /(?:h\(\s*['"]form['"]|jsx\(\s*['"]form['"]|<form(?=[\s>/]))/g;

const FORM_SLOT_CLASS = /(?<![-\w])(?:wb-formRows?(?![\w-])|wb-field(?![\w-]))/;

function isFormContainer(token) {
  return token.split(/(?=[A-Z])/).some((word) => /^(?:fields?|forms?)$/i.test(word))
    || /^(?:fields?|forms?)$/i.test(token);
}

function rowSpacingOf(property, value) {
  const prop = property.toLowerCase();
  const first = value.trim().split(/\s+/)[0] ?? '';
  if (prop === 'gap' || prop === 'row-gap') return ZERO_LENGTH.test(first) ? null : prop;
  if (prop === 'margin-top' || prop === 'margin-bottom' || prop === 'margin-block'
    || prop === 'margin-block-start' || prop === 'margin-block-end') {
    return ZERO_LENGTH.test(first) ? null : prop;
  }
  if (prop === 'margin') {
    const parts = value.trim().split(/\s+/);
    const vertical = [parts[0] ?? '', parts.length >= 3 ? (parts[2] ?? '') : (parts[0] ?? '')];
    return vertical.some((one) => !ZERO_LENGTH.test(one)) ? prop : null;
  }
  return null;
}

function parsedRootOf(css, onBroken) {
  try {
    return postcss.parse(css);
  } catch (error) {
    onBroken(messageOf(error));
    return null;
  }
}

function readTextOf(file) {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

function selfManagedRowsIn(root) {
  if (root === null) return [];
  const hits = [];
  root.walkRules((rule) => {
    const selector = rule.selector.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\s+/g, ' ').trim();
    const form = Array.from(selector.matchAll(/\.([A-Za-z][\w-]*)/g), (one) => one[1])
      .filter((token) => isFormContainer(token) && !NOT_A_FORM.test(token));
    if (form.length === 0) return;
    rule.walkDecls((decl) => {
      const prop = rowSpacingOf(decl.prop, decl.value);
      if (prop === null) return;
      hits.push({
        line: decl.source?.start?.line ?? 1,
        selector: selector.slice(0, 60),
        prop,
        decl: `${decl.prop}: ${decl.value}`.slice(0, 60),
      });
    });
  });
  return hits;
}

function handwrittenRowsIn(text) {
  const lines = text.split('\n');
  const hits = [];
  const claimed = new Set();
  for (let at = 0; at < lines.length; at += 1) {
    const open = lines[at].match(FORM_LABEL_ELEMENT);
    if (open === null) continue;
    const tag = open[1];
    const named = (() => {
      const found = lines[at].match(/className\s*=\s*(?:\{([^}]*)\}|"([^"]*)")/);
      return LABEL_CLASS.test(found?.[1] ?? found?.[2] ?? '');
    })();
    const close = new RegExp(`</${tag}>`);
    let end = -1;
    let keyed = false;
    for (let scan = at; scan < Math.min(lines.length, at + 5); scan += 1) {
      if (I18N_LABEL_KEY.test(lines[scan])) keyed = true;
      if (close.test(lines[scan])) {
        end = scan;
        break;
      }
    }
    if (end < 0 || (!named && !keyed)) continue;
    for (let scan = end + 1; scan < Math.min(lines.length, end + 13); scan += 1) {
      if (FORM_LAYER.test(lines[scan])) break;
      const control = lines[scan].match(FORM_CONTROL);
      if (control === null) continue;
      if (!claimed.has(scan)) {
        claimed.add(scan);
        hits.push({ line: scan + 1, labelLine: at + 1, control: control[1] });
      }
      break;
    }
  }
  return hits;
}

function shortNameOf(name) {
  return name.startsWith('@') ? name.slice(name.indexOf('/') + 1) : name;
}

function exemptionKeyOf(pkg, file) {
  return `${shortNameOf(pkg.manifest.name)}:${posixRelativeOf(pkg.dir, file)}`;
}

function pushHits({ set, key, hits, sink, seen, build }) {
  const exempt = set.has(key);
  for (const hit of hits) {
    seen?.add(key);
    if (exempt) continue;
    sink.push(build(hit));
  }
}

const FORM_ROW_EXEMPT = new Map([]);

const FORM_ACTIONS_EXEMPT = new Map([]);

const FORM_EXEMPT = new Map([]);

const ANCHOR_EXEMPT = new Map([
  [
    'module-demo-anchor-exempt:src/components/IssueRow.tsx',
    '自检探针：整行链接形态的裸 `<a>`（仅在这个临时探针包中出现）',
  ],
  [
    'module-argocd:src/components/views/EnvRows.tsx',
    '图标按钮 / 按钮外观 / 整行链接：外观与交互沿用既有视图，文字链接已使用 kit 的 Link',
  ],
  [
    'module-argocd:src/components/views/IdentityFields.tsx',
    '图标按钮 / 按钮外观：登录入口沿用既有视图，文字链接已使用 kit 的 Link',
  ],
  [
    'module-coding-analysis:src/components/views/AnalysisBody.tsx',
    '图标按钮：卡片角上的外链按钮，不是正文文字链接',
  ],
  [
    'module-coding-analysis:src/components/views/AnalysisStates.tsx',
    '按钮外观的链接：空态行动区，沿用既有视图',
  ],
  [
    'module-coding-analysis:src/components/views/EnvSettings.tsx',
    '按钮外观的链接：设置区行动入口，沿用既有视图',
  ],
  [
    'module-coding-issues:src/components/IssueRow.tsx',
    '整行链接：缺陷行整行可点击，不是正文文字链接',
  ],
]);

export const STYLE_EXEMPTIONS = Object.freeze({
  formRow: FORM_ROW_EXEMPT,
  actionArea: FORM_ACTIONS_EXEMPT,
  form: FORM_EXEMPT,
  anchor: ANCHOR_EXEMPT,
});

function bareControlsIn(text) {
  const hits = [];
  for (const one of BARE_CONTROLS) {
    const pattern = new RegExp(
      `(?:h\\(\\s*['"]${one.tag}['"]|jsx\\(\\s*['"]${one.tag}['"]|<${one.tag}(?=[\\s>/]))`,
      'g',
    );
    for (const match of text.matchAll(pattern)) {
      if (one.tag === 'input' && NATIVE_ONLY_INPUT.test(text.slice(match.index, match.index + 220))) continue;
      hits.push({ ...one, line: text.slice(0, match.index).split('\n').length });
    }
  }
  return hits;
}

function bareFormsIn(text) {
  return Array.from(text.matchAll(BARE_FORM), (match) => ({
    line: text.slice(0, match.index).split('\n').length,
  }));
}

function bareAnchorsIn(text) {
  BARE_ANCHOR.lastIndex = 0;
  return Array.from(text.matchAll(BARE_ANCHOR), (match) => ({
    line: text.slice(0, match.index).split('\n').length,
  }));
}

const CLASS_TOKEN = /(^|[^-\w])\.?(wb-[a-zA-Z0-9-]+)/g;

const SOURCE_BOARD = fileURLToPath(new URL('../../../core/src/shared/styles/board.css', import.meta.url));
const SOURCE_COMPONENTS = fileURLToPath(new URL('../../../shared/src/components', import.meta.url));
const INSTALLED_BOARD = join('node_modules', '@dsh-workbench', 'core', 'dist', 'board.css');
const INSTALLED_COMPONENTS = join('node_modules', '@dsh-workbench', 'shared', 'src', 'components');

const SOURCE_SHELL_SRC = fileURLToPath(new URL('../../../core/src', import.meta.url));
const SOURCE_SHARED_SRC = fileURLToPath(new URL('../../../shared/src', import.meta.url));
const SHELL_FONT_SCALE_FILES = [
  fileURLToPath(new URL('../../../core/src/shared/styles/tokens/scale.css', import.meta.url)),
  fileURLToPath(new URL('../../../core/src/shared/styles/tokens.css', import.meta.url)),
];
const FONT_DOC = '`@dsh-workbench/core` 的 `skills/workbench-module-diy/PANEL.md` §6「字号与重点」';

function packageNameOf(dir, fallback) {
  const manifest = readJsonObject(join(dir, 'package.json'));
  return typeof manifest?.['name'] === 'string' ? manifest['name'] : fallback;
}

function fontRootsIn(modules) {
  const roots = [];
  for (const [dir, fallback] of [
    [SOURCE_SHELL_SRC, '@dsh-workbench/core'],
    [SOURCE_SHARED_SRC, '@dsh-workbench/shared'],
  ]) {
    if (existsSync(dir)) roots.push({ label: packageNameOf(join(dir, '..'), fallback), dir });
  }
  for (const pkg of modules) roots.push({ label: pkg.manifest.name, dir: pkg.dir });
  return roots;
}

function installedUnder(dir, tail) {
  let at = resolve(dir);
  for (;;) {
    const candidate = join(at, tail);
    if (existsSync(candidate)) return candidate;
    const parent = dirname(at);
    if (parent === at) return undefined;
    at = parent;
  }
}

function cssFilesIn(dir) {
  try {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = join(dir, entry.name);
      return entry.isDirectory() ? cssFilesIn(full) : entry.name.endsWith('.css') ? [full] : [];
    });
  } catch {
    return [];
  }
}

function contractFilesFor(moduleDir) {
  const board = existsSync(SOURCE_BOARD) ? SOURCE_BOARD : installedUnder(moduleDir, INSTALLED_BOARD);
  const components = existsSync(SOURCE_COMPONENTS)
    ? SOURCE_COMPONENTS
    : installedUnder(moduleDir, INSTALLED_COMPONENTS);
  return [
    ...(board === undefined ? [] : [board]),
    ...(components === undefined ? [] : cssFilesIn(components)),
  ];
}

function classNamesIn(css, onBroken = () => {}) {
  const root = parsedRootOf(css, onBroken);
  if (root === null) return [];
  const names = [];
  root.walkRules((rule) => {
    for (const match of rule.selector.matchAll(/\.([A-Za-z][\w-]*)/g)) names.push(match[1]);
  });
  return names;
}

function contractOf(moduleDir, onBroken = () => {}) {
  const files = contractFilesFor(moduleDir);
  if (files.length === 0) return null;
  return new Set(
    files.flatMap((file) =>
      classNamesIn(readFileSync(file, 'utf8'), (reason) =>
        onBroken(`${posixRelativeOf(process.cwd(), file) || file}：样式表解析不了（${reason}）—— 借用类这一项对这份文件没有检查`),
      ),
    ),
  );
}

function isTestSource(file) {
  return /(^|[\\/])__tests__[\\/]/.test(file) || /\.test\.[cm]?tsx?$/.test(file);
}

export function contractsOf(modules, onBroken = () => {}) {
  return new Map(modules.map((pkg) => [pkg.dir, contractOf(pkg.dir, onBroken)]));
}

const TOKEN_TABLE = fileURLToPath(new URL('../../tokens.json', import.meta.url));

function tokenTableOf(file) {
  const attempt = readJsonAttempt(file);
  if (!attempt.ok) return { kind: 'unreadable', detail: messageOf(attempt.error) };
  const parsed = attempt.value;
  if (parsed === null || typeof parsed !== 'object') return { kind: 'unreadable', detail: '清单不是对象' };
  const dsw = Array.isArray(parsed.dsw) ? parsed.dsw.filter((one) => typeof one === 'string') : undefined;
  const wb = Array.isArray(parsed.wb) ? parsed.wb.filter((one) => typeof one === 'string') : undefined;
  const fontSizes = Array.isArray(parsed.fontSizes)
    ? parsed.fontSizes.filter((one) => typeof one === 'number')
    : [];
  if (dsw === undefined || wb === undefined) return { kind: 'unreadable', detail: '清单缺少 dsw 或 wb 列表' };
  return { dsw, wb, fontSizes, source: typeof parsed.source === 'string' ? parsed.source : file };
}

export function tokensOf(modules, { tokensFile } = {}) {
  const problems = [];
  if (modules.length === 0) return { problems, note: null, dshTokens: null };
  const file = tokensFile ?? TOKEN_TABLE;
  const table = tokenTableOf(file);
  if (table.kind === 'unreadable') {
    return {
      problems: [
        `令牌清单读不到（${file}）：${table.detail} —— 样式判据无法核对 --dsw-* / --wb-* 令牌名；用 --tokens 指一份清单，或恢复仓内的 tokens.json`,
      ],
      note: null,
      dshTokens: null,
    };
  }
  const known = new Set([...table.dsw, ...table.wb]);
  const source = `清单 ${table.source}`;
  const hits = [];
  for (const pkg of modules) {
    for (const file of sourceFilesOf(pkg.dir, { extensions: null, skipDirs: ['node_modules', 'dist'] })) {
      if (!/\.(css|ts|tsx)$/.test(file) || isTestSource(file)) continue;
      const text = readTextOf(file);
      if (text === null) continue;
      text.split('\n').forEach((line, index) => {
        for (const match of line.matchAll(/var\(\s*(--(?:dsw|wb)-[a-z0-9-]+)/g)) {
          hits.push({ pkg: pkg.manifest.name, file: posixRelativeOf(pkg.dir, file), line: index + 1, name: match[1] });
        }
      });
    }
  }
  const unknown = hits.filter((hit) => !known.has(hit.name));
  for (const hit of unknown) {
    const pool = hit.name.startsWith('--dsw-') ? table.dsw : table.wb;
    const near = nearestTokens(hit.name, pool);
    problems.push(
      `${hit.pkg}: ${hit.file}:${hit.line} 用了 ${hit.name}，令牌清单里没有它 —— ` +
        (near.length === 0 ? '清单中没有任何相近项' : `相近项：${near.join(' / ')}`) +
        `（${source}）`,
    );
  }
  const dshTokens =
    table.fontSizes.length === 0
      ? null
      : {
          entries: table.fontSizes.map((size) => ({
            name: 'font-size',
            values: { light: `${String(size)}px`, dark: `${String(size)}px` },
          })),
        };
  const note =
    hits.length === 0
      ? null
      : unknown.length > 0
        ? `${unknown.length} 处令牌名不在令牌清单中（${source}）`
        : `令牌名 ${hits.length} 处均在令牌清单中（${source}）`;
  return { problems, note, dshTokens };
}

export function shellFormOf(modules, { onBroken = () => {}, exemptions = STYLE_EXEMPTIONS } = {}) {
  const problems = [];
  const anchors = [];
  const controls = [];
  const rows = [];
  const actionAreas = [];
  const forms = [];
  const formRowHits = new Set();
  const actionAreaHits = new Set();
  const formHits = new Set();
  const anchorHits = new Set();
  for (const pkg of modules) {
    for (const file of sourceFilesOf(pkg.dir, { extensions: null, skipDirs: ['node_modules', 'dist'] })) {
      if (!/\.(css|ts|tsx)$/.test(file)) continue;
      const text = readTextOf(file);
      if (text === null) continue;
      const lines = text.split('\n');
      const rel = posixRelativeOf(pkg.dir, file);
      const shellProblem = (line, offender) => {
        problems.push(
          `${pkg.manifest.name}: ${rel}:${line} 定义了工作台类的 CSS 规则 —— ` +
            `${offender}（这个复合选择器里没有模块自己的类：工作台的类由渲染它的组件负责，` +
            '需要修改请与工作台维护者沟通，不要在之后覆盖它）',
        );
      };

      if (/\.css$/.test(file)) {
        const root = parsedRootOf(text, (reason) =>
          onBroken(
            `${pkg.manifest.name}: ${rel}：样式表解析不了（${reason}）—— 行距 / 表单 / 操作区这几项对这份文件没有检查`,
          ),
        );
        if (root !== null) {
          for (const hit of shellRuleHitsOf(root)) shellProblem(hit.line, hit.selector);
        }
        const key = exemptionKeyOf(pkg, file);
        const exemptRows = exemptions.formRow.has(key);
        for (const hit of selfManagedRowsIn(root)) {
          formRowHits.add(key);
          if (exemptRows) continue;
          rows.push(
            `${pkg.manifest.name}: ${rel}:${hit.line} 模块自己管了行距（${hit.selector} 的 ${hit.decl}）—— ` +
              `行距归 FormRow(s)（行距只有这一档，模块不得自行编写）：` +
              `${(lines[hit.line - 1] ?? '').trim().slice(0, 80)}`,
          );
        }
      } else {
        lines.forEach((line, index) => {
          for (const offender of lineShellRulesIn(line)) shellProblem(index + 1, offender);
        });
      }

      if (isTestSource(file)) continue;
      if (!/\.tsx?$/.test(file)) continue;
      const key = exemptionKeyOf(pkg, file);
      const at = (hit) => `${pkg.manifest.name}: ${posixRelativeOf(pkg.dir, file)}:${hit.line}`;
      const tail = (hit) => `${(lines[hit.line - 1] ?? '').trim().slice(0, 80)}`;
      pushHits({
        set: exemptions.anchor,
        seen: anchorHits,
        sink: anchors,
        key,
        hits: bareAnchorsIn(text),
        build: (hit) =>
          `${at(hit)} 手写了裸 <a> —— ` +
          `正文中的文字链接一律使用 kit 的 Link（新窗口、noopener、自带外链小箭头；样式只有这一份）：` +
          tail(hit),
      });
      pushHits({
        set: CONTROL_EXEMPT,
        sink: controls,
        key,
        hits: bareControlsIn(text),
        build: (hit) =>
          `${at(hit)} 手写了裸 <${hit.tag}>（${hit.what}）—— ` +
          `使用 ${hit.use}（手写版本使用浏览器默认样式：悬停、禁用、焦点环、色板都需要自行实现，且不跟随主题）：` +
          tail(hit),
      });
      if (/\.tsx$/.test(file)) {
        pushHits({
          set: exemptions.formRow,
          seen: formRowHits,
          sink: rows,
          key,
          hits: handwrittenRowsIn(text),
          build: (hit) =>
            `${at(hit)} 手写的「标签 + 控件」行（标签在 ${hit.labelLine} 行，控件是 ${hit.control}）—— ` +
            `使用 FormRow：标签归它（面 → 行 → 控件，中间那层归 FormRow(s)）：` +
            tail(hit),
        });
      }
      lines.forEach((line, index) => {
        if (!ACTION_AREA_CLASS.test(line)) return;
        actionAreaHits.add(key);
        if (exemptions.actionArea.has(key)) return;
        actionAreas.push(
          `${pkg.manifest.name}: ${posixRelativeOf(pkg.dir, file)}:${index + 1} 手写了操作区（借了工作台的槽类 wb-formActions）—— ` +
            `使用 kit 的 FormActions（主操作在右、一个区一个 primary、danger 紧挨其左侧且有二次确认、` +
            '间距与窄容器换行都归它）：' +
            `${line.trim().slice(0, 80)}`,
        );
      });
      pushHits({
        set: exemptions.form,
        seen: formHits,
        sink: forms,
        key,
        hits: bareFormsIn(text),
        build: (hit) =>
          `${at(hit)} 手写了裸 <form> —— ` +
          '改用 kit 的 Form（fields 传入，其余全部归它：行的排布 / 校验时机 / 错误位置 / 提交如何被阻止 / ' +
          '第一处错误如何定位 / 操作区如何排列）：' +
          tail(hit),
      });
      lines.forEach((line, index) => {
        const slot = line.match(FORM_SLOT_CLASS);
        if (slot === null) return;
        formHits.add(key);
        if (exemptions.form.has(key)) return;
        forms.push(
          `${pkg.manifest.name}: ${posixRelativeOf(pkg.dir, file)}:${index + 1} 手写了表单的行（借了工作台的槽类 ${slot[0]}）—— ` +
            '改用 kit 的 Form（面 → 行 → 控件：标签 + 控件这一行归 FormRow(s)，整张表单归 Form）：' +
            `${line.trim().slice(0, 80)}`,
        );
      });
    }
  }
  return {
    problems,
    anchors,
    controls,
    rows,
    actionAreas,
    forms,
    hits: { formRow: formRowHits, actionArea: actionAreaHits, form: formHits, anchor: anchorHits },
  };
}

export function borrowOf(modules, contracts = new Map()) {
  const borrowed = [];
  for (const pkg of modules) {
    const contract = contracts.get(pkg.dir);
    if (contract === null || contract === undefined) continue;
    for (const file of sourceFilesOf(pkg.dir, { extensions: null, skipDirs: ['node_modules', 'dist'] })) {
      if (!/\.tsx?$/.test(file) || isTestSource(file)) continue;
      const text = readTextOf(file);
      if (text === null) continue;
      const lines = text.split('\n');
      lines.forEach((line, index) => {
        for (const match of line.matchAll(CLASS_TOKEN)) {
          const name = match[2];
          if (line[match.index + match[0].indexOf(name) - 1] === '-') continue;
          if (name.endsWith('-')) continue;
          if (contract.has(name)) continue;
          borrowed.push(
            `${pkg.manifest.name}: ${posixRelativeOf(pkg.dir, file)}:${index + 1} 借用了 ${name}，契约里没有它 —— ${line.trim().slice(0, 100)}`,
          );
        }
      });
    }
  }

  const bindings = [];
  for (const pkg of modules) {
    const defined = new Map();
    for (const file of sourceFilesOf(pkg.dir, { extensions: null, skipDirs: ['node_modules', 'dist'] })) {
      if (!/\.module\.css$/.test(file)) continue;
      const text = readFileSync(file, 'utf8').replace(/:global\([^)]*\)/g, '');
      defined.set(file, new Set(Array.from(text.matchAll(/\.([A-Za-z][\w-]*)/g), (m) => m[1])));
    }
    for (const file of sourceFilesOf(pkg.dir, { extensions: null, skipDirs: ['node_modules', 'dist'] })) {
      if (!/\.tsx?$/.test(file) || isTestSource(file)) continue;
      const text = readFileSync(file, 'utf8');
      for (const hit of text.matchAll(/import\s+([A-Za-z_$][\w$]*)\s+from\s+'([^']*\.module\.css)'/g)) {
        const bind = hit[1];
        const names = defined.get(resolve(dirname(file), hit[2]));
        if (names === undefined) continue;
        for (const use of text.matchAll(new RegExp(`\\b${bind}\\.([A-Za-z_$][\\w$]*)`, 'g'))) {
          if (names.has(use[1])) continue;
          bindings.push(
            `${pkg.manifest.name}: ${posixRelativeOf(pkg.dir, file)} 用了 ${bind}.${use[1]}，` +
              `${posixRelativeOf(pkg.dir, resolve(dirname(file), hit[2]))} 中没有这个类`,
          );
        }
      }
    }
  }
  return { borrowed, bindings };
}

function staleExemptRowsOf(present, hitSet, table, label) {
  const rows = [];
  for (const [key, reason] of table) {
    const owner = key.slice(0, key.indexOf(':'));
    if (!present.has(owner) || hitSet.has(key)) continue;
    rows.push(`${key} 仍在 ${label} 中，但已不再命中任何一处 —— 按棘轮删除这一行（原由：${reason}）`);
  }
  return rows;
}

export function exemptRatchetOf(modules, hits, exemptions = STYLE_EXEMPTIONS) {
  const present = new Set(modules.map((pkg) => shortNameOf(pkg.manifest.name)));
  return {
    staleRows: staleExemptRowsOf(present, hits.formRow, exemptions.formRow, 'FORM_ROW_EXEMPT'),
    staleActionRows: staleExemptRowsOf(present, hits.actionArea, exemptions.actionArea, 'FORM_ACTIONS_EXEMPT'),
    staleFormRows: staleExemptRowsOf(present, hits.form, exemptions.form, 'FORM_EXEMPT'),
    staleAnchorRows: staleExemptRowsOf(present, hits.anchor, exemptions.anchor, 'ANCHOR_EXEMPT'),
  };
}

export function fontAuditOf(modules, dshTokens) {
  const fontScale = fontScaleOf(SHELL_FONT_SCALE_FILES, dshTokens);
  return fontScaleNotes(
    auditFontSizes({ roots: fontRootsIn(modules), scale: fontScale }),
    fontScale,
    { doc: FONT_DOC, dshMissing: dshTokens === null },
  );
}
