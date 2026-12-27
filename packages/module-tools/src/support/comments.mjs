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
  const found = [];
  let at = 0;
  let quote = null;
  while (at < text.length) {
    const ch = text[at];
    if (quote !== null) {
      if (ch === '\\') at += 2;
      else {
        if (ch === quote) quote = null;
        at += 1;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      at += 1;
      continue;
    }
    if (ch === '/' && text[at + 1] === '*') {
      const end = text.indexOf('*/', at + 2);
      if (end === -1) break;
      found.push({ pos: at, end: end + 2 });
      at = end + 2;
      continue;
    }
    at += 1;
  }
  return found;
}
