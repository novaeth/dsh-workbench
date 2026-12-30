import postcss from 'postcss';
import ts from 'typescript';

export function tsCommentRanges(text) {
  const source = ts.createSourceFile('scan.tsx', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found = new Map();
  const add = (ranges) => {
    for (const range of ranges ?? []) found.set(range.pos, range);
  };
  const visit = (node) => {
    add(ts.getLeadingCommentRanges(text, node.getFullStart()));
    add(ts.getTrailingCommentRanges(text, node.getEnd()));
    ts.forEachChild(node, visit);
  };
  visit(source);
  add(ts.getLeadingCommentRanges(text, 0));
  add(ts.getTrailingCommentRanges(text, text.length));
  return [...found.values()].sort((a, b) => a.pos - b.pos);
}

export function cssCommentRanges(text) {
  const root = postcss.parse(text);
  const found = [];
  root.walkComments((comment) => {
    const start = comment.source?.start?.offset;
    const end = comment.source?.end?.offset;
    if (start === undefined || end === undefined) return;
    found.push({ pos: start, end: end + 1 });
  });
  return found;
}

const COMMENT_DIRECTIVE = /^(?:\/\/|\/\*)\s*(?:!?\s*@(?:license|preserve)\b|eslint-(?:disable|enable)\b|@ts-(?:ignore|expect-error|nocheck|check)\b|@vitest-|@jest-|@flow\b|@jsx|prettier-ignore\b|global\b|exported\b|c8\b|v8\b|istanbul\b|#\s*sourceMappingURL\b|@__PURE__|#__PURE__|\/?\s*<reference\b)/u;

function hasExportModifier(node) {
  return (
    ts.canHaveModifiers(node) &&
    (ts.getModifiers(node)?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) ?? false)
  );
}

function allowedJsDocEnds(text, memberInterfaces) {
  const source = ts.createSourceFile('doc-policy.tsx', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const ends = new Set();
  const add = (node) => {
    for (const range of ts.getLeadingCommentRanges(text, node.getFullStart()) ?? []) {
      const raw = text.slice(range.pos, range.end);
      if (raw.startsWith('/**') && raw !== '/**/') ends.add(range.end);
    }
  };
  const visit = (node) => {
    if (hasExportModifier(node) || ts.isExportDeclaration(node) || ts.isExportAssignment(node)) add(node);
    if (ts.isInterfaceDeclaration(node) && memberInterfaces.has(node.name.text)) {
      for (const member of node.members) add(member);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return ends;
}

export function commentViolationsOf(text, { css = false, allowJsDoc = false, memberJsDoc = [] } = {}) {
  const ranges = css
    ? cssCommentRanges(text)
    : tsCommentRanges(text).map((range) => ({ pos: range.pos, end: range.end }));
  const allowed = !css && allowJsDoc ? allowedJsDocEnds(text, new Set(memberJsDoc)) : null;
  const bad = [];
  for (const range of ranges) {
    const raw = text.slice(range.pos, range.end);
    if (!css && COMMENT_DIRECTIVE.test(raw)) continue;
    if (allowed !== null && allowed.has(range.end)) continue;
    bad.push(text.slice(0, range.pos).split('\n').length);
  }
  return bad;
}
