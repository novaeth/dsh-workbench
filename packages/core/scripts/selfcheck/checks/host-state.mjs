import { existsSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import { PKG, SHARED_SRC, SRC, reportFindings, walk } from '../lib.mjs';

const HOST_DIRS = [
  join(SRC, 'app', 'host'),
  join(SRC, 'kernel', 'host'),
  join(SRC, 'shared', 'api', 'host'),
  join(SRC, 'modules'),
];

const EXTRA = [join(SRC, 'app', 'host.ts')];

const ALLOWED = new Map([
  ['src/shared/api/host/diy/held-notices.ts', new Set(['hostDiag', 'HOST'])],
  ['src/shared/api/host/diag/diag-routes.ts', new Set(['BY_ROOT'])],
  ['src/shared/api/host/diy-recon/diy-types.ts', new Set(['cache'])],
  ['src/shared/api/host/git/git-probe.ts', new Set(['probeCache', 'inFlight'])],
  ['src/shared/api/host/release/bundle-version-blocks.ts', new Set(['holdLog'])],
  ['src/shared/api/host/release/module-version-facts.ts', new Set(['refusalLog'])],
  ['src/modules/panels/model/market-transaction/market-remove.ts', new Set(['chain'])],
  ['src/modules/panels/model/publish/publish-preflight.ts', new Set(['supported'])],
]);

const TOP_LET = /^(export\s+)?(let|var)\s+([A-Za-z_$][\w$]*)/;
const TOP_COLLECTION = /^(export\s+)?const\s+([A-Za-z_$][\w$]*)\s*=\s*new\s+(Map|Set)\b/;
const TOP_STATE_FACTORY = /^(export\s+)?const\s+([A-Za-z_$][\w$]*)\s*=\s*(createHeldNotices|createLiveCaptures|createRecordSession|createWaitNoticers|createGatePassStore)\b/;
const GLOBAL_WRITE = /globalThis\.[A-Za-z_$][\w$]*\s*=[^=]|Object\.defineProperty\(globalThis|Reflect\.set\(globalThis/;

function sourceFiles() {
  const out = [...EXTRA.filter((file) => existsSync(file))];
  for (const dir of HOST_DIRS) {
    for (const file of walk(dir)) {
      if (!file.endsWith('.ts') || file.endsWith('.test.ts')) continue;
      if (dir === join(SRC, 'modules') && !file.split('\\').join('/').includes('/model/')) continue;
      out.push(file);
    }
  }
  return out;
}

function allSourceFiles() {
  return [...walk(SRC), ...walk(SHARED_SRC)]
    .filter((file) => (file.endsWith('.ts') || file.endsWith('.tsx')) && !file.endsWith('.test.ts') && !file.endsWith('.test.tsx'));
}

function mutableFindings() {
  const findings = [];
  for (const file of sourceFiles()) {
    const rel = relative(PKG, file).split('\\').join('/');
    const allowed = ALLOWED.get(rel) ?? new Set();
    const source = readFileSync(file, 'utf8');
    source.split('\n').forEach((line, index) => {
      const letMatch = TOP_LET.exec(line);
      if (letMatch !== null && !allowed.has(letMatch[3])) {
        findings.push(`${rel}:${index + 1} 未登记的模块级可变绑定（${letMatch[3]}）`);
        return;
      }
      const collection = TOP_COLLECTION.exec(line);
      const factory = TOP_STATE_FACTORY.exec(line);
      if (factory !== null && !allowed.has(factory[2])) {
        findings.push(`${rel}:${index + 1} 未登记的模块级状态容器（${factory[2]}）`);
        return;
      }
      if (collection === null || allowed.has(collection[2])) return;
      const calls = collection[3] === 'Map' ? ['.set(', '.delete(', '.clear('] : ['.add(', '.delete(', '.clear('];
      if (calls.some((call) => source.includes(`${collection[2]}${call}`))) {
        findings.push(`${rel}:${index + 1} 未登记的模块级可变 ${collection[3]}（${collection[2]} 被写入）`);
      }
    });
  }
  return findings;
}

function globalFindings() {
  const findings = [];
  for (const file of allSourceFiles()) {
    const rel = relative(PKG, file).split('\\').join('/');
    const source = readFileSync(file, 'utf8');
    source.split('\n').forEach((line, index) => {
      if (GLOBAL_WRITE.test(line)) findings.push(`${rel}:${index + 1} ${line.trim()}`);
    });
  }
  return findings;
}

const STATE_TITLE = '★ 宿主侧模块级可变状态都有明确归属（插件实例容器或登记过的宿主服务）';

const GLOBAL_TITLE = '★ globalThis 只读不写（平台调用照旧）';

export const checks = [
  { title: STATE_TITLE, run: (_ctx, report) => reportFindings(report, STATE_TITLE, mutableFindings(), '没有匿名单例') },
  { title: GLOBAL_TITLE, run: (_ctx, report) => reportFindings(report, GLOBAL_TITLE, globalFindings(), '生产代码没有写 globalThis') },
];
