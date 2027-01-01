import { existsSync, readdirSync, statSync } from 'node:fs';
import GithubSlugger from 'github-slugger';
import MarkdownIt from 'markdown-it';
import { dirname, join, relative, resolve } from 'node:path';
import { GATE_STEPS } from '../../gate/steps.mjs';
import { fencedBlocksOf } from '../../lib/markdown-fences.mjs';
import { ROOT, SKILL_DIR, hasRolesBlock, read } from '../lib.mjs';
import { fail, finding, inProbe, pass, verdictOf, withGate } from './common.mjs';

const MODULE_TOOLS_SRC = join(ROOT, 'packages/module-tools/src');
const ARCHITECTURE = join(ROOT, 'ARCHITECTURE.md');

export function walkMarkdown(dir) {
  const out = [];
  const visit = (here) => {
    for (const entry of readdirSync(here)) {
      const full = join(here, entry);
      let stat;
      try {
        stat = statSync(full);
      } catch {
        continue;
      }
      if (stat.isDirectory()) visit(full);
      else if (entry.endsWith('.md')) out.push(full);
    }
  };
  if (existsSync(dir)) visit(dir);
  return out;
}

export function linksOf(text) {
  return [...text.matchAll(/\]\(([^)\s]+)\)/g)].map((match) => match[1]);
}

export function checksMetadataFindings(text) {
  const findings = [];
  if (!/summary:/.test(text)) findings.push(finding('packages/module-tools/src/check.mjs', 1, 'CHECKS 缺 summary', '补 title / summary / layer'));
  if (!/layer:/.test(text)) findings.push(finding('packages/module-tools/src/check.mjs', 1, 'CHECKS 缺 layer', '补 title / summary / layer'));
  if (!/--list/.test(text)) findings.push(finding('packages/module-tools/src/check.mjs', 1, '没有 --list', '加 --list --json'));
  return findings;
}

export const DOC_SKIP = new Set([
  'node_modules',
  '.git',
  'dist',
  'coverage',
  'site-dist',
  '.verify',
  '.doc-audit',
  'private-docs',
  '.agents',
  '.pnpm-store',
  'src.hidden',
]);

export function firstPartyDocs() {
  const out = [];
  const visit = (here) => {
    for (const entry of readdirSync(here)) {
      if (DOC_SKIP.has(entry)) continue;
      const full = join(here, entry);
      let stat;
      try {
        stat = statSync(full);
      } catch {
        continue;
      }
      if (stat.isDirectory()) {
        if (full !== ROOT) visit(full);
        continue;
      }
      if (entry.endsWith('.md')) out.push(full);
    }
  };
  visit(ROOT);
  return out.sort();
}

export function proseLinesOf(text) {
  const { lines, lineIndexes } = fencedBlocksOf(text);
  const out = [];
  for (const [index, line] of lines.entries()) {
    if (lineIndexes.has(index)) continue;
    out.push({ line: index + 1, text: line.replace(/`[^`]*`/g, '') });
  }
  return out;
}

const markdown = new MarkdownIt({ html: true });

function headingTextOf(inline) {
  return (inline.children ?? [])
    .map((child) => {
      if (child.type === 'text' || child.type === 'code_inline' || child.type === 'image') return child.content;
      if (child.type === 'softbreak' || child.type === 'hardbreak') return ' ';
      return '';
    })
    .join('');
}

export function headingSlugsOf(text) {
  const slugs = new Set();
  const slugger = new GithubSlugger();
  const tokens = markdown.parse(text, {});
  tokens.forEach((token, index) => {
    if (token.type === 'heading_open') {
      const inline = tokens[index + 1];
      if (inline?.type === 'inline') slugs.add(slugger.slug(headingTextOf(inline)));
      return;
    }
    if (token.type === 'html_block' || token.type === 'html_inline') {
      for (const anchor of token.content.matchAll(/<a\s+(?:id|name)="([^"]+)"/g)) slugs.add(anchor[1]);
    }
  });
  return slugs;
}

function resolveDocTarget(file, ref) {
  const clean = ref.split('?')[0];
  const direct = clean.startsWith('/') ? join(ROOT, clean) : resolve(dirname(file), clean);
  if (existsSync(direct)) return direct;
  const base = clean.split('/').pop();
  const matches = firstPartyDocs().filter((one) => one.split('/').pop() === base);
  return matches.length === 1 ? matches[0] : undefined;
}

export function docLinksOf(text) {
  const out = [];
  for (const { line, text: flat } of proseLinesOf(text)) {
    for (const match of flat.matchAll(/\]\(([^)\s]+)\)/g)) out.push({ link: match[1], line });
  }
  return out;
}

export function missingDocLinksOf(files, base = ROOT) {
  const findings = [];
  for (const file of files) {
    const rel = relative(base, file).split('\\').join('/');
    const text = read(file);
    const slugs = headingSlugsOf(text);
    for (const { link, line } of docLinksOf(text)) {
      if (/^(?:https?:|mailto:)/.test(link)) continue;
      if (link.startsWith('#')) {
        if (!slugs.has(decodeURIComponent(link.slice(1)))) {
          findings.push(finding(rel, line, `锚点不存在 ${link}`, '改成现有标题的锚点'));
        }
        continue;
      }
      const [pathPart, anchor] = link.split('#');
      const target = resolveDocTarget(file, pathPart);
      if (target === undefined || !existsSync(target)) {
        findings.push(finding(rel, line, `死链 ${link}`, '修链接或删文件'));
        continue;
      }
      if (anchor === undefined || anchor === '' || !target.endsWith('.md')) continue;
      if (!headingSlugsOf(read(target)).has(decodeURIComponent(anchor))) {
        findings.push(finding(rel, line, `锚点不存在 ${link}`, '改成目标文档现有标题的锚点'));
      }
    }
  }
  return findings;
}

export function referenceFindingsOf(files) {
  const findings = [];
  for (const file of files) {
    const rel = relative(ROOT, file).split('\\').join('/');
    for (const { line, text } of proseLinesOf(read(file))) {
      for (const match of text.matchAll(/(?:\]\(([^)\s]+)\)|([A-Za-z0-9_./-]+\.md))\s*§(\d+)(?!\.\d)/g)) {
        const ref = match[1] ?? match[2];
        const num = match[3];
        const target = resolveDocTarget(file, ref);
        if (target === undefined || !target.endsWith('.md')) continue;
        const numbers = new Set();
        for (const one of proseLinesOf(read(target))) {
          const heading = one.text.match(/^#{1,6}\s+(\d+)(?:[.\s]|$)/);
          if (heading !== null) numbers.add(heading[1]);
        }
        if (numbers.has(num)) continue;
        findings.push(
          finding(rel, line, `§${num} 在 ${relative(ROOT, target).split('\\').join('/')} 里没有对应章节`, '改章节号或换成精确链接'),
        );
      }
    }
  }
  return findings;
}

export function missingLinksOf(files, base) {
  const findings = [];
  for (const file of files) {
    const rel = relative(base, file).split('\\').join('/');
    for (const link of linksOf(read(file))) {
      const target = link.split('#')[0];
      if (target === '') continue;
      if (existsSync(resolve(dirname(file), target))) continue;
      findings.push(finding(rel, 1, `死链 ${link}`, '修链接或删文件'));
    }
  }
  return findings;
}

export function missingIndexEntries(router, files, base) {
  const findings = [];
  for (const file of files) {
    const rel = relative(base, file).split('\\').join('/');
    if (rel === 'SKILL.md') continue;
    if (router.includes(rel.split('/').pop() ?? rel)) continue;
    findings.push(finding(rel, 1, '索引没有指向', '在 SKILL.md 补路由'));
  }
  return findings;
}

export function packageHasScript(pkg, name) {
  return typeof pkg.scripts?.[name] === 'string';
}

export function defaultCheckHasTarget() {
  return GATE_STEPS.some((step) => step.name === 'check:gates:target');
}

export function chainTargetPolicy(allGreen, inCheck) {
  return allGreen ? inCheck : !inCheck;
}

export const docGates = {
  'SK-2': withGate(() => {
      const findings = missingLinksOf(walkMarkdown(SKILL_DIR), SKILL_DIR);
      return verdictOf(findings, '链接都通');
    }, () => {
      return inProbe({ 'a.md': '[x](missing.md)\n' }, ({ tmp, at }) => missingLinksOf([at('a.md')], tmp).length === 1);
    }),
  'SK-3': withGate(() => {
      const findings = missingIndexEntries(read(join(SKILL_DIR, 'SKILL.md')), walkMarkdown(SKILL_DIR), SKILL_DIR);
      return verdictOf(findings, '索引全覆盖');
    }, () => {
      return inProbe({ 'A.md': '# A\n' }, ({ tmp, at }) => missingIndexEntries('# SKILL\n', [at('A.md')], tmp).length === 1);
    }),
  'DOC-1': withGate(() => {
      const text = read(ARCHITECTURE);
      const ok = text.includes('arch-guard:begin roles') && text.includes('arch-guard:end roles');
      return ok ? pass('roles 管理块存在') : fail([finding('ARCHITECTURE.md', 1, '缺 roles 管理块', '用 --render-docs 生成')]);
    }, () => {
      return hasRolesBlock('<!-- arch-guard:begin roles -->\n<!-- arch-guard:end roles -->');
    }),
  'DOC-2': withGate(() => {
      const findings = checksMetadataFindings(read(join(MODULE_TOOLS_SRC, 'check.mjs')));
      return verdictOf(findings, '元数据可生成文档');
    }, () => {
      return checksMetadataFindings('').length === 3;
    }),
  'DOC-3': withGate(() => {
      const files = firstPartyDocs();
      const findings = [...missingDocLinksOf(files), ...referenceFindingsOf(files)];
      return verdictOf(findings, `${files.length} 份文档链接都通`);
    }, () => {
      return inProbe(
        { 'ARCHITECTURE.md': '# A\n\n## 1. 包\n', 'a.md': '[x](missing.md)\n[y](#nope)\n[z](ARCHITECTURE.md) §9\n' },
        ({ tmp, at }) => {
          const files = [at('a.md'), at('ARCHITECTURE.md')];
          return missingDocLinksOf(files, tmp).length === 2 && referenceFindingsOf(files).length === 1;
        },
      );
    }),
  'CHAIN-1': withGate(() => {
      const pkg = JSON.parse(read(join(ROOT, 'package.json')));
      return packageHasScript(pkg, 'check:gates:target')
        ? pass('check:gates:target 已存在')
        : fail([finding('package.json', 1, '缺 check:gates:target', '加脚本入口')]);
    }, () => {
      return packageHasScript({ scripts: { 'check:gates:target': 'x' } }, 'check:gates:target');
    }),
};

