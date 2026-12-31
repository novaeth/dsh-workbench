import postcss from 'postcss';

export function cssRootOf(text) {
  return postcss.parse(text);
}

export function classNamesIn(root) {
  const names = new Set();
  root.walkRules((rule) => {
    for (const hit of rule.selector.matchAll(/\.(-?[_A-Za-z][\w-]*)/g)) names.add(hit[1]);
  });
  return names;
}

export function selectorMatchesIn(root, pattern) {
  const found = [];
  root.walkRules((rule) => {
    for (const hit of rule.selector.matchAll(pattern)) found.push(hit[0]);
  });
  return found;
}

export function customPropertiesIn(root) {
  const names = new Set();
  root.walkDecls((decl) => {
    if (decl.prop.startsWith('--')) names.add(decl.prop);
  });
  return names;
}

export function varReferencesIn(root) {
  const names = new Set();
  const collect = (text) => {
    for (const hit of text.matchAll(/var\(\s*(--[\w-]+)/g)) names.add(hit[1]);
  };
  root.walkDecls((decl) => {
    collect(decl.value);
  });
  root.walkAtRules((atRule) => {
    collect(atRule.params);
  });
  return names;
}

export function keyframesNamesIn(root) {
  const names = new Set();
  root.walkAtRules((atRule) => {
    if (/^keyframes$/i.test(atRule.name)) names.add(atRule.params.trim());
  });
  return names;
}

export function topLevelBlocksIn(root) {
  return root.nodes.filter((node) => node.type !== 'comment').length;
}

export function hasRuleDeclaration(root, selector, prop, value) {
  let found = false;
  root.walkRules((rule) => {
    if (rule.selector.trim() !== selector) return;
    rule.walkDecls(prop, (decl) => {
      if (value.test(decl.value.trim())) found = true;
    });
  });
  return found;
}
