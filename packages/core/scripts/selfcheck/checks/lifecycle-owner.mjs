import { existsSync, readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { REPO, SHARED_SRC, SRC, reportFindings, walk } from '../lib.mjs';

const TITLE = '★ 一次性生命周期与最新票守卫只走共享 createLifetime（不得再手写 disposed / started / stopped）';

const ALLOWED = new Set([
  'packages/shared/src/lib/lifetime.ts',
]);

const FLAG = /\blet\s+(?:disposed|started|stopped|cancelled)\b/;
const LOCAL_TICKET = /\b(?:interface|type)\s+LatestTicket\b|\bcreateLatestTickets\s*\(/;

function sourceFiles() {
  const out = [];
  for (const root of [SRC, SHARED_SRC]) {
    if (!existsSync(root)) continue;
    for (const file of walk(root)) {
      if (!/\.(?:ts|tsx)$/.test(file)) continue;
      const normalized = file.split('\\').join('/');
      if (normalized.includes('/__tests__/') || normalized.includes('/testing/')) continue;
      out.push(file);
    }
  }
  return out;
}

function findings() {
  const out = [];
  for (const file of sourceFiles()) {
    const rel = relative(REPO, file).split('\\').join('/');
    if (ALLOWED.has(rel)) continue;
    const source = readFileSync(file, 'utf8');
    source.split('\n').forEach((line, index) => {
      if (FLAG.test(line) || LOCAL_TICKET.test(line)) out.push(`${rel}:${index + 1}`);
    });
  }
  return out;
}

export const checks = [
  {
    title: TITLE,
    run(_ctx, report) {
      reportFindings(
        report,
        TITLE,
        findings(),
        '生产代码零手写生命周期旗标（唯一 owner：shared/src/lib/lifetime.ts）',
      );
    },
  },
];
