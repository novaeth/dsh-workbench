import { createRule } from '@arch-guard/core';

export const ruleOf = (domain, level, id, title, hint, run) =>
  createRule({ id, domain, level, severity: 'error', title, hint, run });

export function findingOf(rule, file, line, column, text, hint) {
  const hit = { rule, file, line, text, hint };
  return column === undefined ? hit : { ...hit, column };
}

export function importHitsOf(ctx, rule, keep, visit) {
  const findings = [];
  for (const record of ctx.records) {
    if (!keep(record)) continue;
    for (const fact of ctx.facts.get(record.rel)?.imports ?? []) {
      const hit = visit(record, fact);
      if (hit !== undefined) findings.push(findingOf(rule, record.rel, fact.line, fact.column, hit[0], hit[1]));
    }
  }
  return findings;
}

export function lineHitsOf(ctx, rule, keep, visit) {
  const findings = [];
  for (const record of ctx.records) {
    if (!keep(record)) continue;
    const source = ctx.sourceOf(record.rel);
    if (source === undefined) continue;
    source.split('\n').forEach((line, index) => {
      const text = line.trim();
      if (text === '') return;
      const hit = visit(text, line);
      if (hit !== undefined) findings.push(findingOf(rule, record.rel, index + 1, undefined, hit[0], hit[1]));
    });
  }
  return findings;
}
