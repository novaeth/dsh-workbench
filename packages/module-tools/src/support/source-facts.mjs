import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { isUnitId } from '@dsh-workbench/shared/contract/unit/unit-id';
import { importsOf, parseSourceOf, resolveLocal } from './import-facts.mjs';

const OBJECT_AGGREGATES = new Set(['values', 'entries', 'keys']);
const NAMED_NODE_KINDS = new Set([
  ts.SyntaxKind.PropertyAssignment,
  ts.SyntaxKind.PropertyDeclaration,
  ts.SyntaxKind.PropertySignature,
  ts.SyntaxKind.MethodDeclaration,
  ts.SyntaxKind.MethodSignature,
]);

function isSites(node) {
  return ts.isIdentifier(node) && node.text === 'SITES';
}

function propertyNameText(name) {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name)) return name.text;
  return undefined;
}

function colonAfterName(node, sourceFile) {
  const children = node.getChildren(sourceFile);
  return children.length > 1 && children[1].kind === ts.SyntaxKind.ColonToken;
}

function stringValue(node) {
  return node !== undefined && ts.isStringLiteral(node) ? node.text : undefined;
}

function callStringValue(node) {
  if (node === undefined) return undefined;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  return undefined;
}

function literalTypeString(node) {
  return node !== undefined && ts.isLiteralTypeNode(node) ? stringValue(node.literal) : undefined;
}

function propertyStringValue(node) {
  if (ts.isPropertyAssignment(node)) return stringValue(node.initializer);
  if (ts.isPropertySignature(node)) return literalTypeString(node.type);
  if (ts.isPropertyDeclaration(node)) return literalTypeString(node.type);
  return undefined;
}

function namedNode(node) {
  if (ts.isLabeledStatement(node)) return node.label;
  if (ts.isBindingElement(node)) return node.propertyName;
  return NAMED_NODE_KINDS.has(node.kind) ? node.name : undefined;
}

function isSitesRooted(node) {
  if (isSites(node)) return true;
  if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) return isSitesRooted(node.expression);
  if (ts.isCallExpression(node)) return isSitesRooted(node.expression);
  if (ts.isAsExpression(node) || ts.isNonNullExpression(node)) return isSitesRooted(node.expression);
  return false;
}

function startsWithStringQuote(node, sourceFile, source) {
  const at = node.getStart(sourceFile);
  return source[at] === "'" || source[at] === '"';
}

export function sourceFactsOf(source, fileName = 'source.tsx') {
  const text = String(source ?? '');
  const factsFileName = String(fileName);
  const { sourceFile, lineOf } = parseSourceOf(text, factsFileName);
  const stringLiterals = [];
  const imports = importsOf(text, {
    fileName: factsFileName,
    forms: ['import', 'side-effect', 'export', 'dynamic'],
  });
  const identifiers = [];
  const propertyStrings = [];
  const callStrings = [];
  const propertySites = [];
  const elementSites = [];
  const destructuredSites = [];
  const siteLiterals = [];
  let siteDynamic = false;
  let recipeLike = false;
  let hasLiteralOrigin = false;
  const visit = (node) => {
    if (ts.isIdentifier(node)) identifiers.push({ name: node.text, line: lineOf(node) });
    if (ts.isStringLiteral(node)) stringLiterals.push(node.text);
    if (ts.isCallExpression(node)) {
      if (
        ts.isPropertyAccessExpression(node.expression) &&
        node.expression.questionDotToken === undefined &&
        ts.isIdentifier(node.expression.expression) &&
        node.expression.expression.text === 'Object' &&
        ts.isIdentifier(node.expression.name) &&
        OBJECT_AGGREGATES.has(node.expression.name.text) &&
        node.arguments[0] !== undefined &&
        isSitesRooted(node.arguments[0])
      ) {
        siteDynamic = true;
      }
      const callee = node.expression;
      let calleeName;
      let receiver;
      if (ts.isIdentifier(callee)) {
        calleeName = callee.text;
      } else if (ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.name)) {
        calleeName = callee.name.text;
        if (ts.isIdentifier(callee.expression)) receiver = callee.expression.text;
      }
      const firstValue = callStringValue(node.arguments[0]);
      if (calleeName !== undefined && firstValue !== undefined) {
        callStrings.push({
          name: calleeName,
          ...(receiver === undefined ? {} : { receiver }),
          value: firstValue,
          line: lineOf(node),
        });
      }
    }
    if (ts.isPropertyAccessExpression(node)) {
      if (
        node.questionDotToken === undefined &&
        isSites(node.expression) &&
        ts.isIdentifier(node.name) &&
        isUnitId(node.name.text)
      ) {
        propertySites.push(node.name.text);
      }
    }
    if (ts.isElementAccessExpression(node) && isSites(node.expression)) {
      const argument = node.argumentExpression;
      if (ts.isStringLiteral(argument)) {
        if (isUnitId(argument.text)) elementSites.push(argument.text);
      } else if (!startsWithStringQuote(argument, sourceFile, text)) {
        siteDynamic = true;
      }
    }
    if (ts.isVariableDeclaration(node) && node.initializer !== undefined) {
      if (node.type === undefined && ts.isIdentifier(node.name) && isSitesRooted(node.initializer)) {
        siteDynamic = true;
      }
      if (ts.isObjectBindingPattern(node.name) && isSitesRooted(node.initializer)) {
        for (const element of node.name.elements) {
          if (
            element.dotDotDotToken !== undefined ||
            (element.propertyName !== undefined && ts.isComputedPropertyName(element.propertyName))
          ) {
            siteDynamic = true;
            continue;
          }
          const key =
            element.propertyName === undefined
              ? ts.isIdentifier(element.name)
                ? element.name.text
                : undefined
              : propertyNameText(element.propertyName);
          if (key !== undefined && isUnitId(key)) destructuredSites.push(key);
        }
      }
    }
    if (ts.isSpreadAssignment(node) && isSitesRooted(node.expression)) siteDynamic = true;
    if (ts.isAsExpression(node) && isSites(node.expression)) siteDynamic = true;
    const name = namedNode(node);
    if (name !== undefined) {
      const nameText = propertyNameText(name);
      if (
        (ts.isIdentifier(name) && (name.text === 'request' || name.text === 'steps')) &&
        colonAfterName(node, sourceFile)
      ) {
        recipeLike = true;
      }
      if (nameText === 'site' && colonAfterName(node, sourceFile)) {
        const value = propertyStringValue(node);
        if (value !== undefined && isUnitId(value)) siteLiterals.push(value);
      }
      if (nameText !== undefined && colonAfterName(node, sourceFile)) {
        const value = propertyStringValue(node);
        if (value !== undefined) propertyStrings.push({ name: nameText, value, line: lineOf(node) });
      }
      if (
        ts.isIdentifier(name) &&
        name.text === 'origin' &&
        colonAfterName(node, sourceFile)
      ) {
        const value = propertyStringValue(node);
        if (value !== undefined && /^https?:\/\//u.test(value)) hasLiteralOrigin = true;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return {
    stringLiterals,
    imports,
    identifiers,
    propertyStrings,
    callStrings,
    sites: {
      names: [...propertySites, ...elementSites, ...destructuredSites],
      dynamic: siteDynamic,
      recipeSites: recipeLike ? siteLiterals : [],
      hasLiteralOrigin,
    },
  };
}

export function mountedFactsOf(mounted) {
  return { prefs: mounted?.prefs !== undefined };
}

export function reachableFrom(pkgDir, unit, entry) {
  const seen = new Set();
  const start = join(pkgDir, entry);
  if (!existsSync(start)) return seen;
  const queue = [start];
  while (queue.length > 0) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    const text = readFileSync(file, 'utf8');
    for (const one of sourceFactsOf(text, file).imports) {
      if (one.typeOnly) continue;
      const next = resolveLocal(pkgDir, unit, file, one.specifier);
      if (next !== undefined && !seen.has(next)) queue.push(next);
    }
  }
  return seen;
}
