import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';

import { REPO, check, reportFindings, walk } from '../lib.mjs';

const TITLE = '★ [dsh-workbench] 值守卫只许走 shared/contract/guards，不许另起同形助手或内联判定';

const OWNER = 'packages/shared/src/contract/guards.ts';

const CODE = /\.(?:tsx?)$/;

const relOf = (file) => relative(REPO, file).split('\\').join('/');

function sourceFiles() {
  return walk(join(REPO, 'packages'), { match: (name) => CODE.test(name) })
    .map((file) => ({ file, rel: relOf(file) }))
    .filter(({ rel }) => /^packages\/[^/]+\/src\//.test(rel) && rel !== OWNER && !/\.test\./.test(rel));
}

function lineOf(sf, node) {
  return sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
}

function isTypeofCompare(node) {
  if (!ts.isBinaryExpression(node)) return undefined;
  if (node.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken) return undefined;
  if (!ts.isTypeOfExpression(node.left) || !ts.isStringLiteral(node.right)) return undefined;
  if (!ts.isIdentifier(node.left.expression)) return undefined;
  return { name: node.left.expression.text, kind: node.right.text };
}

function isNullCompare(node, name) {
  if (!ts.isBinaryExpression(node)) return false;
  if (node.operatorToken.kind !== ts.SyntaxKind.ExclamationEqualsEqualsToken) return false;
  if (!ts.isIdentifier(node.left)) return false;
  return node.left.text === name && node.right.kind === ts.SyntaxKind.NullKeyword;
}

function flattenAnd(node, out) {
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) {
    flattenAnd(node.left, out);
    flattenAnd(node.right, out);
    return;
  }
  out.push(node);
}

function inlineHits(sf) {
  const hits = [];
  const visit = (node) => {
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) {
      const parent = node.parent;
      if (!(parent && ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken)) {
        const parts = [];
        flattenAnd(node, parts);
        for (const part of parts) {
          const cmp = isTypeofCompare(part);
          if (cmp === undefined || cmp.kind !== 'object') continue;
          if (parts.some((other) => isNullCompare(other, cmp.name))) {
            hits.push(`${lineOf(sf, node)} 内联 typeof-object 判定`);
            break;
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return hits;
}

function typeofKindsIn(expr, param) {
  const kinds = new Set();
  const visit = (node) => {
    const cmp = isTypeofCompare(node);
    if (cmp !== undefined && cmp.name === param) kinds.add(cmp.kind);
    ts.forEachChild(node, visit);
  };
  visit(expr);
  return kinds;
}

function trimmedParam(node, param) {
  if (ts.isIdentifier(node)) return node.text === param;
  if (ts.isPropertyAccessExpression(node) && node.name.text === 'trim' && ts.isIdentifier(node.expression)) {
    return node.expression.text === param;
  }
  if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
    return node.expression.name.text === 'trim' && ts.isIdentifier(node.expression.expression) && node.expression.expression.text === param;
  }
  return false;
}

function emptyCompare(node, param) {
  if (!ts.isBinaryExpression(node)) return false;
  const op = node.operatorToken.kind;
  if (op !== ts.SyntaxKind.ExclamationEqualsEqualsToken && op !== ts.SyntaxKind.EqualsEqualsEqualsToken) return false;
  return trimmedParam(node.left, param) && ts.isStringLiteral(node.right) && node.right.text === '';
}

function stringGuardOnly(expr, param) {
  if (ts.isParenthesizedExpression(expr)) return stringGuardOnly(expr.expression, param);
  if (ts.isBinaryExpression(expr) && expr.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) {
    const leftOk = (() => {
      const cmp = isTypeofCompare(expr.left);
      return cmp !== undefined && cmp.name === param && cmp.kind === 'string';
    })();
    if (leftOk) return emptyCompare(expr.right, param);
    return stringGuardOnly(expr.left, param) && stringGuardOnly(expr.right, param);
  }
  if (ts.isConditionalExpression(expr)) {
    const test = expr.condition;
    const testCmp = isTypeofCompare(test);
    if (!(testCmp !== undefined && testCmp.name === param && testCmp.kind === 'string')) return false;
    return trimmedParam(expr.whenTrue, param) && ts.isStringLiteral(expr.whenFalse);
  }
  const cmp = isTypeofCompare(expr);
  if (cmp !== undefined && cmp.name === param && cmp.kind === 'string') return true;
  return false;
}

function guardExprOf(body) {
  if (body === undefined) return undefined;
  if (!ts.isBlock(body)) return body;
  if (body.statements.length !== 1) return undefined;
  const only = body.statements[0];
  if (ts.isReturnStatement(only)) return only.expression;
  if (ts.isIfStatement(only)) return only.expression;
  return undefined;
}

function localHits(sf) {
  const hits = [];
  const consider = (name, fn) => {
    if (fn === undefined || fn.parameters.length !== 1) return;
    const param = fn.parameters[0].name;
    if (!ts.isIdentifier(param)) return;
    const expr = guardExprOf(fn.body);
    if (expr === undefined) return;
    const kinds = typeofKindsIn(expr, param.text);
    if (kinds.has('object')) {
      hits.push(`${lineOf(sf, fn)} 本地守卫 ${name}()`);
      return;
    }
    if (kinds.has('string') && kinds.size === 1 && stringGuardOnly(expr, param.text)) {
      hits.push(`${lineOf(sf, fn)} 本地守卫 ${name}()`);
    }
  };
  const visit = (node) => {
    if (ts.isFunctionDeclaration(node) && node.name !== undefined) consider(node.name.text, node);
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
      const init = node.initializer;
      if (init !== undefined && (ts.isArrowFunction(init) || ts.isFunctionExpression(init))) {
        consider(node.name.text, init);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return hits;
}

export function guardHits(files) {
  const out = [];
  for (const { rel, text } of files) {
    const kind = rel.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
    const sf = ts.createSourceFile(rel, text, ts.ScriptTarget.Latest, true, kind);
    for (const hit of [...inlineHits(sf), ...localHits(sf)]) out.push(`${rel}:${hit}`);
  }
  return out;
}

function localGuardFindings() {
  return guardHits(sourceFiles().map(({ file, rel }) => ({ rel, text: readFileSync(file, 'utf8') })));
}

export const checks = [
  check(TITLE, (_ctx, report) => reportFindings(report, TITLE, localGuardFindings(), '值守卫形状零命中')),
];
