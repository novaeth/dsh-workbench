import { COLLOQUIAL, TERMINOLOGY, matches } from './scripts/copy-terms.mjs';

const BANNED = [...COLLOQUIAL, ...TERMINOLOGY];

function stripCitations(line) {
  return line.replace(/「[^」]*」/g, '').replace(/`[^`]*`/g, '');
}

function wordingTerms(parsed) {
  const text = [parsed.header, parsed.body, parsed.footer]
    .filter((part) => typeof part === 'string' && part !== '')
    .join('\n');
  const hits = new Set();
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) continue;
    const context = stripCitations(trimmed);
    for (const [term, replacement] of BANNED) {
      if (!matches(term, context)) continue;
      hits.add(replacement === '' ? `删掉「${term}」` : `「${term}」改成「${replacement}」`);
    }
  }
  if (hits.size === 0) return [true];
  return [false, `提交信息命中文案词表：${[...hits].join('；')}。按 .agents/skills/wording/TERMS.md 改写；引述旧文案放「」里`];
}

export default {
  extends: ['@commitlint/config-conventional'],
  plugins: [{ rules: { 'wording-terms': wordingTerms } }],
  rules: {
    'header-max-length': [2, 'always', 100],
    'body-max-line-length': [2, 'always', 200],
    'footer-max-line-length': [2, 'always', 200],
    'wording-terms': [2, 'always'],
  },
};
