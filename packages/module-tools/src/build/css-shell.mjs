import postcss from 'postcss';
import ts from 'typescript';

const SHELL_CLASS = /^wb-[A-Za-z0-9-]+$/;
const CLASS_TOKEN = /\.([A-Za-z_-][\w-]*)/g;
const SELECTOR_TEXT = /^[\s,>+~.:#*()&[\]\w-]*$/;
const KEYFRAMES_NAME = /^wb-[a-z0-9-]+$/;

function compoundsOf(selector) {
  return selector
    .split(',')
    .flatMap((part) => part.trim().split(/[\s>+~]+/))
    .filter((compound) => compound !== '');
}

function classesIn(compound) {
  return Array.from(compound.matchAll(CLASS_TOKEN), (match) => match[1]);
}

function normalizedSelectorOf(selector) {
  return selector.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\s+/g, ' ').trim();
}

export function shellOnlyCompound(selector) {
  if (!SELECTOR_TEXT.test(selector)) return undefined;
  return compoundsOf(selector).find((compound) => {
    const classes = classesIn(compound);
    return classes.length > 0 && classes.every((name) => SHELL_CLASS.test(name));
  });
}

export function shellRuleHitsOf(root) {
  const found = [];
  root.walkRules((rule) => {
    const selector = normalizedSelectorOf(rule.selector);
    if (shellOnlyCompound(selector) !== undefined) {
      found.push({ selector, line: rule.source?.start?.line ?? 1 });
    }
  });
  root.walkAtRules((atRule) => {
    if (atRule.name.toLowerCase() !== 'keyframes') return;
    const name = atRule.params.trim();
    if (KEYFRAMES_NAME.test(name)) {
      found.push({ selector: `@keyframes ${name}`, line: atRule.source?.start?.line ?? 1 });
    }
  });
  return found;
}

export function lineShellRulesIn(cssText) {
  const found = [];
  for (const line of cssText.split('\n')) {
    const brace = line.indexOf('{');
    if (brace >= 0 && shellOnlyCompound(line.slice(0, brace)) !== undefined) {
      found.push(line.slice(0, brace).trim());
    }
    const keyframes = /@keyframes\s+(wb-[a-z0-9-]+)/.exec(line);
    if (keyframes !== null) found.push(`@keyframes ${keyframes[1]}`);
  }
  return found;
}

function parsedRulesOf(css) {
  try {
    return { ok: true, selectors: shellRuleHitsOf(postcss.parse(css)).map((hit) => hit.selector) };
  } catch {
    return { ok: false, selectors: [] };
  }
}

export function inlinedShellRules(artifactText) {
  const source = ts.createSourceFile('artifact.js', artifactText, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const found = [];
  const visit = (node) => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      const css = node.text;
      if (css.includes('{')) {
        const parsed = parsedRulesOf(css);
        if (parsed.ok) found.push(...parsed.selectors);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return [...new Set(found)];
}
