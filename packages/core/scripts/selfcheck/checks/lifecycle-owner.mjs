import { existsSync, readFileSync } from 'node:fs';
import ts from 'typescript';
import { relative } from 'node:path';
import { REPO, SHARED_SRC, SRC, reportFindings, walk } from '../lib.mjs';

const TITLE = '★ 一次性生命周期与最新票守卫只走共享 createLifetime / onceOf（不得再手写生命周期旗标）';

const ALLOWED = new Set([
  'packages/shared/src/lib/lifetime.ts',
]);

const FLAGS = new Set(['disposed', 'started', 'stopped', 'cancelled', 'closed', 'finished', 'alive']);
const EXEMPT = new Set(['packages/core/src/app/layouts/market/registry/PackageRegistryDialog.tsx|alive']);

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
    const kind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
    const text = readFileSync(file, 'utf8');
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
    const record = (node) => {
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      out.push(`${rel}:${line}`);
    };
    const visit = (node) => {
      if (ts.isVariableDeclarationList(node) && (node.flags & ts.NodeFlags.Let) !== 0) {
        for (const declaration of node.declarations) {
          if (
            ts.isIdentifier(declaration.name) &&
            FLAGS.has(declaration.name.text) &&
            !EXEMPT.has(`${rel}|${declaration.name.text}`)
          ) {
            record(declaration);
          }
        }
      } else if (
        (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) &&
        node.name.text === 'LatestTicket'
      ) {
        record(node);
      } else if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'createLatestTickets') {
        record(node);
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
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
