import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { pkg, REPO } from '../lib.mjs';

const DIR = pkg('skills/workbench-module-diy');
const LIMITS = { total: 98854, 'diy-board': 72382, 'diy-tweak': 32359, 'diy-write-record': 17584 };
const TITLE = '★ DIY skill 重量棘轮：总字数与每条流程可达字数只减不增';

function docsOf() {
  const docs = new Map();
  for (const name of readdirSync(DIR)) {
    if (name.endsWith('.md')) docs.set(name, readFileSync(join(DIR, name), 'utf8'));
  }
  return docs;
}

export function weightsOf(docs) {
  const flow = docs.get('FLOW.md') ?? '';
  const weights = { total: 0 };
  for (const value of docs.values()) weights.total += [...value].length;
  const parts = flow.split(/\n## `([^`]+)`/);
  for (let index = 1; index < parts.length; index += 2) {
    const id = parts[index];
    const names = new Set(['SKILL.md', 'FLOW.md']);
    for (const match of parts[index + 1].matchAll(/\]\(([A-Za-z0-9_.-]+\.md)\)/g)) names.add(match[1]);
    let sum = 0;
    for (const name of names) {
      const text = docs.get(name);
      if (text !== undefined) sum += [...text].length;
    }
    weights[id] = sum;
  }
  return weights;
}

function problemsOf(weights) {
  const bad = [];
  for (const [name, limit] of Object.entries(LIMITS)) {
    const actual = weights[name];
    if (actual === undefined) {
      bad.push(`FLOW.md 缺流程 ${name}`);
      continue;
    }
    if (actual > limit) bad.push(`${name} ${actual} > ${limit}`);
  }
  return bad;
}

export const checks = [
  {
    title: TITLE,
    run(_ctx, report) {
      const weights = weightsOf(docsOf());
      const bad = problemsOf(weights);
      const dirty = problemsOf({ ...weights, 'diy-board': (LIMITS['diy-board'] ?? 0) + 1 });
      const clean = problemsOf(weights);
      const selfTest = dirty.length === 1 && clean.length === 0;
      report(
        TITLE,
        bad.length === 0 && selfTest,
        bad.length === 0
          ? `总 ${String(weights.total)}/${String(LIMITS.total)} · ${Object.entries(LIMITS)
              .filter(([name]) => name !== 'total')
              .map(([name, limit]) => `${name} ${String(weights[name])}/${String(limit)}`)
              .join(' · ')}`
          : `${relative(REPO, DIR)}：${bad.join('；')}（删旧加新，别抬上限）`,
      );
    },
  },
];
