import {
  classNamesIn,
  cssRootOf,
  customPropertiesIn,
  hasRuleDeclaration,
  keyframesNamesIn,
  selectorMatchesIn,
  topLevelBlocksIn,
  varReferencesIn,
} from '../../../module-tools/src/build/css-facts.mjs';

const CEILING = [
  ['rightbar.css', 10],
  ['sidebar.css', 48],
  ['sidebar-app.css', 43],
];

const ANIMATION_KEYWORDS = new Set(
  'none linear ease ease-in ease-out ease-in-out infinite alternate alternate-reverse reverse normal forwards backwards both running paused step-start step-end initial inherit unset revert important'.split(
    ' ',
  ),
);

const MODULE_FACING = new Set([
  '--wb-len-3-4em',
  '--wb-len-neg-1-5',
  '--wb-len-neg-8',
  '--wb-len-132',
  '--wb-len-5',
  '--wb-len-96',
  '--wb-line-15',
  '--wb-len-52',
  '--wb-len-30',
]);

export function injectedBracesOf(css) {
  const root = cssRootOf(css);
  return { passed: true, detail: `${root.nodes.length} 条顶层节点解析通过` };
}

export function injectedUndefinedVarsOf(css) {
  const root = cssRootOf(css);
  const definedVars = customPropertiesIn(root);
  const usedVars = [...varReferencesIn(root)].filter((name) => /^--wb-[a-z0-9-]+$/.test(name));
  const undefinedVars = usedVars.filter((name) => !definedVars.has(name));
  return { passed: undefinedVars.length === 0, detail: undefinedVars.join('、') };
}

export function shellClassOwnersOf({ sheets, sources }) {
  const rendered = new Set();
  const namesOf = new Map();
  for (const sheet of sheets) {
    const root = cssRootOf(sheet.text);
    const names = selectorMatchesIn(root, /\.(wb-[A-Za-z][A-Za-z0-9]*)/g).map((hit) => hit.slice(1));
    namesOf.set(sheet.name, [...new Set(names)]);
  }
  for (const source of sources) {
    for (const names of namesOf.values()) {
      for (const name of names) {
        if (new RegExp(`(?<![A-Za-z0-9-])${name}(?![A-Za-z0-9])`).test(source.text)) rendered.add(name);
      }
    }
  }
  const unowned = [...namesOf].flatMap(([sheet, names]) =>
    names.filter((name) => !rendered.has(name)).map((name) => `${sheet}:${name}`),
  );
  return {
    passed: unowned.length === 0,
    detail:
      unowned.length === 0
        ? `${[...namesOf.values()].flat().length} 个类都有组件在渲染`
        : `没人拥有：${unowned.join('、')}`,
  };
}

export function styleSheetCeilingsOf(texts) {
  const counts = CEILING.map(([name, limit]) => {
    const text = texts[name];
    return { name, limit, blocks: text === undefined ? 0 : topLevelBlocksIn(cssRootOf(text)) };
  });
  const over = counts.filter(({ blocks, limit }) => blocks > limit);
  return {
    passed: over.length === 0,
    detail:
      over.length === 0
        ? counts.map(({ name, blocks, limit }) => `${name} ${blocks}/${limit}`).join(' · ')
        : over.map(({ name, blocks, limit }) => `${name} 涨到 ${blocks}（上限 ${limit}）`).join(' · '),
  };
}

export function injectedModuleCssOf({ injectedCss, moduleCssCount }) {
  const hashedRule = [...classNamesIn(cssRootOf(injectedCss))].some((name) => /^[a-z0-9_-]+_[a-z0-9]+_\d+$/.test(name));
  return {
    passed: moduleCssCount === 0 || hashedRule,
    detail: `${moduleCssCount} 份组件样式`,
  };
}

export function moduleClassNamesOf(entries) {
  const missing = [];
  for (const entry of entries) {
    for (const used of entry.used) {
      if (!entry.defined.has(used)) missing.push(`${entry.file}:${used}`);
    }
  }
  return { passed: missing.length === 0, detail: missing.slice(0, 6).join('、') };
}

export function globalClassNamesOf({ defined, sources }) {
  const missing = [];
  for (const source of sources) {
    const usage = /className=(?:"([^"]*)"|\{`([^`]*)`\})/g;
    for (const hit of source.text.matchAll(usage)) {
      const names = (hit[1] ?? hit[2] ?? '')
        .split(' ')
        .map((part) => part.trim())
        .filter((part) => /^wb-[a-z0-9-]+$/.test(part));
      for (const name of names) if (!defined.has(name)) missing.push(`${source.name}:${name}`);
    }
  }
  return { passed: missing.length === 0, detail: missing.slice(0, 6).join('、') };
}

export function animationNamesOf(sources) {
  const missing = [];
  for (const source of sources) {
    const root = cssRootOf(source.text);
    const defined = keyframesNamesIn(root);
    root.walkDecls(/^animation(-name)?$/, (decl) => {
      const value = decl.value.replace(/(?:var|cubic-bezier|steps|calc|min|max|clamp)\([^)]*\)/g, ' ');
      for (const name of value.split(/[\s,]+/)) {
        if (!/^[A-Za-z_][\w-]*$/.test(name) || ANIMATION_KEYWORDS.has(name)) continue;
        if (!defined.has(name)) missing.push(`${source.name}:${name}`);
      }
    });
  }
  return { passed: missing.length === 0, detail: [...new Set(missing)].slice(0, 6).join('、') };
}

export function sourcePickerLayoutOf(css) {
  const root = cssRootOf(css);
  const base = hasRuleDeclaration(root, '.registryOption', 'flex-direction', /^column$/);
  const row = hasRuleDeclaration(root, 'label.registryOption', 'flex-direction', /^row$/);
  const pick = classNamesIn(root).has('registryPick');
  return {
    passed: base && row && pick,
    detail: `基础列 ${base ? '在' : '丢了'} / label 横排 ${row ? '在' : '丢了'} / pick 行 ${pick ? '在' : '丢了'}`,
  };
}

export function sessionRowPinnedOf(css) {
  const root = cssRootOf(css);
  const rowPinned = hasRuleDeclaration(root, '.row', 'flex', /^none$/);
  return {
    passed: rowPinned,
    detail: rowPinned ? '已钉住 flex: none' : '规则体里没有 flex: none',
  };
}

export function tokenLedgerUnresolvedOf({ used, unresolved }) {
  return {
    passed: unresolved.length === 0,
    detail: unresolved.length === 0 ? `${used.size} 个引用都查得到` : unresolved.slice(0, 5).join('、'),
  };
}

export function tokenLedgerDeadOf({ defined, used }) {
  const dead = [...defined].filter((name) => !used.has(name) && !MODULE_FACING.has(name));
  return {
    passed: dead.length === 0,
    detail: dead.length === 0 ? `${defined.size} 个令牌都有人用` : `没人用：${dead.slice(0, 6).join('、')}`,
  };
}
