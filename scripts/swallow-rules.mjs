import { createHash } from 'node:crypto';
import ts from 'typescript';

export const EXCLUDED_BUCKETS = new Set(['failure-return']);

export const OBSERVABLE_CALLS = new Set([
  'log',
  'warn',
  'error',
  'report',
  'emit',
  'notify',
  'trace',
  'debug',
  'fail',
  'failure',
  'invalid',
  'refuse',
  'problem',
  'print',
  'assert',
  'abort',
  'panic',
]);

export const LOGGING_CALL = /^(?:append|write|emit|log|note|warn|report|record|mark|notify)[A-Z_]|(?:Log|Note|Warn|Report)$/;

export const FINDING_RECEIVERS = /problem|finding|issue|error|warn|diagnostic|refus|fail/i;

export const BUCKET_ORDER = ['empty', 'return-literal', 'return-other', 'assign-only', 'control', 'other'];

export function textOf(node, sf) {
  return sf.text.slice(node.getStart(sf), node.getEnd());
}

export function normalText(text) {
  return text.replace(/\s+/g, ' ').trim();
}

export function digestOf(text) {
  return createHash('sha1').update(normalText(text)).digest('hex').slice(0, 12);
}

export function callName(node) {
  if (ts.isIdentifier(node)) return node.text;
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  return '';
}

export function observableIn(node, sf) {
  let found = false;
  const visit = (child) => {
    if (found) return;
    if (ts.isThrowStatement(child)) {
      found = true;
      return;
    }
    if (ts.isCallExpression(child)) {
      const name = callName(child.expression);
      if (OBSERVABLE_CALLS.has(name) || LOGGING_CALL.test(name)) {
        found = true;
        return;
      }
      if (
        /^(?:set|report|mark|note|record|on)[A-Za-z]*(?:Failure|Error|Problem|Refusal|Broken|Corrupt)$/.test(name)
      ) {
        found = true;
        return;
      }
      if (
        ts.isPropertyAccessExpression(child.expression) &&
        child.expression.name.text === 'push' &&
        FINDING_RECEIVERS.test(textOf(child.expression.expression, sf))
      ) {
        found = true;
        return;
      }
    }
    if (ts.isPropertyAccessExpression(child)) {
      const owner = textOf(child.expression, sf);
      if (owner === 'console' || owner === 'process') {
        found = true;
        return;
      }
    }
    if (ts.isBinaryExpression(child) && ts.isPropertyAccessExpression(child.left)) {
      if (textOf(child.left.expression, sf) === 'process' && child.left.name.text === 'exitCode') {
        found = true;
        return;
      }
    }
    ts.forEachChild(child, visit);
  };
  visit(node);
  return found;
}

export function literalLike(node, sf) {
  if (ts.isParenthesizedExpression(node)) return literalLike(node.expression, sf);
  if (ts.isArrayLiteralExpression(node)) return node.elements.every((one) => literalLike(one, sf));
  if (ts.isObjectLiteralExpression(node)) {
    return node.properties.every((one) => {
      if (ts.isShorthandPropertyAssignment(one)) return true;
      if (!ts.isPropertyAssignment(one)) return false;
      return literalLike(one.initializer, sf);
    });
  }
  if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) return true;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return true;
  if (ts.isNumericLiteral(node) || ts.isVoidExpression(node) || ts.isPrefixUnaryExpression(node)) return true;
  return (
    node.kind === ts.SyntaxKind.TrueKeyword ||
    node.kind === ts.SyntaxKind.FalseKeyword ||
    node.kind === ts.SyntaxKind.NullKeyword ||
    node.kind === ts.SyntaxKind.UndefinedKeyword
  );
}

export function failureShape(node) {
  if (ts.isParenthesizedExpression(node)) return failureShape(node.expression);
  if (ts.isObjectLiteralExpression(node)) {
    if (node.properties.some((one) => ts.isPropertyAssignment(one) && one.name.getText() === 'reason')) {
      return true;
    }
    const field = (name, wanted) =>
      node.properties.some(
        (one) => ts.isPropertyAssignment(one) && one.name.getText() === name && one.initializer.getText() === wanted,
      );
    return (
      field('ok', 'false') ||
      field('success', 'false') ||
      field('verified', 'false') ||
      field('kind', "'error'") ||
      field('kind', "'failed'") ||
      field('status', "'failed'") ||
      field('status', "'error'") ||
      field('kind', "'broken'") ||
      field('kind', "'corrupt'") ||
      field('kind', "'unreadable'")
    );
  }
  if (ts.isCallExpression(node)) return /^(?:fail|problem|invalid|refuse)/.test(callName(node.expression));
  return false;
}

export function bucketOf(statements, expression, sf) {
  if (expression !== undefined) {
    if (failureShape(expression)) return 'failure-return';
    return literalLike(expression, sf) ? 'return-literal' : 'return-other';
  }
  if (statements.length === 0) return 'empty';
  if (statements.every((one) => ts.isContinueStatement(one) || ts.isBreakStatement(one))) return 'control';
  const returns = statements.filter((one) => ts.isReturnStatement(one));
  if (returns.length > 0) {
    const shapes = returns.map((one) => {
      if (one.expression === undefined) return 'literal';
      if (failureShape(one.expression)) return 'failure';
      return literalLike(one.expression, sf) ? 'literal' : 'value';
    });
    if (shapes.every((one) => one === 'failure')) return 'failure-return';
    if (shapes.every((one) => one === 'literal')) return 'return-literal';
    return 'return-other';
  }
  const assignments = statements.filter(
    (one) =>
      ts.isExpressionStatement(one) &&
      (ts.isBinaryExpression(one.expression) || ts.isDeleteExpression(one.expression)),
  );
  return assignments.length === statements.length ? 'assign-only' : 'other';
}

export function swallowSiteOf({ file, line, kind, body, bucket }) {
  if (EXCLUDED_BUCKETS.has(bucket)) return undefined;
  const shape = normalText(body);
  return { file, line, kind, bucket, shape, digest: digestOf(shape) };
}

export function keyOf(site) {
  return `${site.file}|${site.kind}|${site.digest}`;
}

export function surplus(sites, baseline) {
  const seen = new Map();
  const out = [];
  for (const site of sites) {
    const key = keyOf(site);
    const at = (seen.get(key) ?? 0) + 1;
    seen.set(key, at);
    if (at > (baseline[key] ?? 0)) out.push(site);
  }
  return out;
}
