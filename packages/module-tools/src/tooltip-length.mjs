import ts from 'typescript';

export const TOOLTIP_LIMITS = { zh: 15, en: 40 };

const TITLE_COMPONENTS = new Set(['Checkbox', 'Button']);
const TOOLTIP_TAGS = new Set(['Tip', 'Tooltip']);
const TOOLTIP_PROP_TARGETS = { ActivityAction: ['hint'] };
const FACTORY_CALLEES = new Set(['h', 'createElement']);
const CONCAT_OPERATORS = new Set([
  ts.SyntaxKind.QuestionQuestionToken,
  ts.SyntaxKind.BarBarToken,
  ts.SyntaxKind.AmpersandAmpersandToken,
]);

export function tooltipDisplayLength(text) {
  return text.replace(/\{[^{}]*\}/g, 'xxxx').replace(/\s+/g, ' ').trim().length;
}

function calleeNameOf(expr) {
  if (ts.isIdentifier(expr)) return expr.text;
  if (ts.isPropertyAccessExpression(expr)) return expr.name.text;
  return '';
}

function tagLocalName(tag) {
  if (ts.isIdentifier(tag)) return tag.text;
  if (ts.isPropertyAccessExpression(tag)) return tag.name.text;
  if (ts.isStringLiteral(tag)) return tag.text;
  return '';
}

function isTitleJsxTag(tagNode) {
  if (ts.isIdentifier(tagNode)) return /^[a-z]/.test(tagNode.text) || TITLE_COMPONENTS.has(tagNode.text);
  return false;
}

function propertyKeyOf(name) {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name)) return name.text;
  return '';
}

function collectExpression(node, mode, push) {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    push({ kind: mode === 'key' ? 'key' : 'literal', text: node.text, pos: node.getStart() });
    return;
  }
  if (ts.isParenthesizedExpression(node)) {
    collectExpression(node.expression, mode, push);
    return;
  }
  if (ts.isConditionalExpression(node)) {
    collectExpression(node.whenTrue, mode, push);
    collectExpression(node.whenFalse, mode, push);
    return;
  }
  if (ts.isBinaryExpression(node) && CONCAT_OPERATORS.has(node.operatorToken.kind)) {
    if (mode === 'key') collectExpression(node.left, mode, push);
    collectExpression(node.right, mode, push);
    return;
  }
  if (mode !== 'key' && ts.isCallExpression(node) && calleeNameOf(node.expression) === 't') {
    const first = node.arguments[0];
    if (first !== undefined) collectExpression(first, 'key', push);
  }
}

function collectFromJsxAttr(initializer, push) {
  if (initializer === undefined) return;
  if (ts.isStringLiteral(initializer)) {
    collectExpression(initializer, 'literal', push);
    return;
  }
  if (ts.isJsxExpression(initializer) && initializer.expression !== undefined) {
    collectExpression(initializer.expression, 'literal', push);
  }
}

export function tooltipRefsOf(sourceText, fileName = 'component.tsx', extraTargets = {}) {
  const scriptKind = fileName.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sourceFile = ts.createSourceFile(fileName, sourceText, ts.ScriptTarget.Latest, true, scriptKind);
  const propTargets = { ...TOOLTIP_PROP_TARGETS, ...extraTargets };
  const refs = [];
  const pushAt = (attrPos) => (item) => {
    refs.push({ ...item, line: sourceFile.getLineAndCharacterOfPosition(attrPos).line + 1 });
  };

  function isTooltipProp(tag, name, titleAllowed) {
    return (TOOLTIP_TAGS.has(tag) && name === 'label') || (propTargets[tag] ?? []).includes(name) || (titleAllowed && name === 'title');
  }

  function visit(node) {
    if (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) {
      const tag = tagLocalName(node.tagName);
      const titleAllowed = isTitleJsxTag(node.tagName);
      for (const prop of node.attributes.properties) {
        if (!ts.isJsxAttribute(prop) || !ts.isIdentifier(prop.name)) continue;
        if (!isTooltipProp(tag, prop.name.text, titleAllowed)) continue;
        collectFromJsxAttr(prop.initializer, pushAt(prop.getStart(sourceFile)));
      }
    }
    if (ts.isCallExpression(node) && FACTORY_CALLEES.has(calleeNameOf(node.expression)) && node.arguments.length >= 2) {
      const tagNode = node.arguments[0];
      const tag = tagLocalName(tagNode);
      const props = node.arguments[1];
      const titleAllowed = TITLE_COMPONENTS.has(tag) || (ts.isStringLiteral(tagNode) && /^[a-z]/.test(tagNode.text));
      if (ts.isObjectLiteralExpression(props)) {
        for (const prop of props.properties) {
          if (!ts.isPropertyAssignment(prop) || !isTooltipProp(tag, propertyKeyOf(prop.name), titleAllowed)) continue;
          collectExpression(prop.initializer, 'literal', pushAt(prop.getStart(sourceFile)));
        }
      }
    }
    if (ts.isPropertyAssignment(node) && propertyKeyOf(node.name) === 'atTitle') {
      collectExpression(node.initializer, 'literal', pushAt(node.getStart(sourceFile)));
    }
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  return refs;
}

export function tooltipLengthFindings({ sourceText, fileName = 'component.tsx', zh = {}, en = {}, extraTargets = {} }) {
  const findings = [];
  const seen = new Set();
  for (const ref of tooltipRefsOf(sourceText, fileName, extraTargets)) {
    const targets =
      ref.kind === 'key'
        ? [
            ['zh', zh[ref.text]],
            ['en', en[ref.text]],
          ]
        : [[/[\u4e00-\u9fa5]/.test(ref.text) ? 'zh' : 'en', ref.text]];
    for (const [lang, value] of targets) {
      if (typeof value !== 'string') continue;
      const limit = TOOLTIP_LIMITS[lang];
      const length = tooltipDisplayLength(value);
      const dedupeKey = `${ref.pos}:${lang}:${value}`;
      if (length <= limit || seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      findings.push({ line: ref.line, lang, length, limit, text: value, key: ref.kind === 'key' ? ref.text : undefined });
    }
  }
  return findings;
}
