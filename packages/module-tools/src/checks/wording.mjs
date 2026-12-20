import { moduleMessagesOf } from '../support/messages.mjs';
import { discoverModulePackages } from '../support/discover.mjs';
import { scopedPackages } from '../support/scope.mjs';
import { COLLOQUIAL, INTERNAL_UI, UI_COLLOQUIAL, matches } from '../copy-terms.mjs';

const EMPTY_PHRASES = [/^操作成功[。！]?$/, /^请稍后(?:再)?试[。！]?$/];

function findingsIn(value, rules) {
  const searchable = value.replace(/\{[^}]*\}/g, '');
  return rules.filter(([term]) => matches(term, searchable));
}

function label(left, right) {
  return right === '' ? `删掉「${left}」` : `把「${left}」改成「${right}」`;
}

export const title = '模块文案';

export async function run(options = {}) {
  const modules = scopedPackages(discoverModulePackages({ root: process.cwd() }), options.scope);
  const problems = [];
  const skipped = [];
  let checked = 0;
  for (const pkg of modules) {
    const unit = pkg.manifest.dsh?.workbench?.unit;
    if (unit === undefined) continue;
    let messages;
    try {
      messages = moduleMessagesOf(pkg.dir, unit);
    } catch (error) {
      problems.push(`${pkg.manifest.name}: client.js 无法加载（${error instanceof Error ? error.message : String(error)}）—— 文案无法检查，先运行 dsh-wb-module build`);
      continue;
    }
    if (messages === undefined) {
      skipped.push(pkg.manifest.name);
      continue;
    }
    checked += 1;
    const zh = messages.zh ?? {};
    for (const [key, value] of Object.entries(zh)) {
      if (typeof value !== 'string') continue;
      if (EMPTY_PHRASES.some((re) => re.test(value.trim()))) {
        problems.push(`${pkg.manifest.name}: messages.zh.${key} 是空话（「${value}」）—— 写发生了什么 + 原因 + 下一步`);
      }
      for (const [term, replacement] of findingsIn(value, [...COLLOQUIAL, ...UI_COLLOQUIAL])) {
        problems.push(`${pkg.manifest.name}: messages.zh.${key} ${label(term, replacement)}（口语词）`);
      }
      for (const [term, replacement] of findingsIn(value, INTERNAL_UI)) {
        problems.push(`${pkg.manifest.name}: messages.zh.${key} ${label(term, replacement)}（内部词不上屏）`);
      }
    }
  }

  if (problems.length > 0) return { status: 'fail', notes: [], problems };
  if (checked === 0) {
    return {
      status: 'skip',
      notes: ['没有可检查的模块文案（模块没带 messages，或 client.js 还没构建）—— 先运行 dsh-wb-module build'],
      problems: [],
    };
  }
  const notes = [`${checked} 个模块的 messages（zh）没有口语词与内部词`];
  if (skipped.length > 0) notes.push(`没带 messages 的模块：${skipped.join(' / ')}`);
  return { status: 'pass', notes, problems: [] };
}
