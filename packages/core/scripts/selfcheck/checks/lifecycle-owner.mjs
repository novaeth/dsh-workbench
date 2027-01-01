import { existsSync, readFileSync } from 'node:fs';
import ts from 'typescript';
import { relative } from 'node:path';
import { REPO, SHARED_SRC, SRC, exemptionProblemsOf, reportFindings, walk } from '../lib.mjs';

const TITLE = '★ 一次性生命周期与最新票守卫只走共享 createLifetime / onceOf（不得再手写生命周期旗标）';

const EXEMPTIONS = [
  {
    file: 'packages/shared/src/lib/lifetime.ts',
    binding: 'disposed',
    why: '生命周期 owner 本体持有 disposed 旗标',
  },
  {
    file: 'packages/shared/src/lib/lifetime.ts',
    binding: 'started',
    why: '生命周期 owner 本体持有 started 旗标',
  },
  {
    file: 'packages/core/src/app/layouts/market/registry/PackageRegistryDialog.tsx',
    binding: 'alive',
    why: 'React effect 视图内取消防护，不跨渲染生命周期',
  },
];

const FLAGS = new Set(['disposed', 'started', 'stopped', 'cancelled', 'closed', 'finished', 'alive']);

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
  const flags = [];
  for (const file of sourceFiles()) {
    const rel = relative(REPO, file).split('\\').join('/');
    const kind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
    const text = readFileSync(file, 'utf8');
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
    const lineOf = (node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
    const record = (node) => {
      out.push(`${rel}:${lineOf(node)}`);
    };
    const visit = (node) => {
      if (ts.isVariableDeclarationList(node) && (node.flags & ts.NodeFlags.Let) !== 0) {
        for (const declaration of node.declarations) {
          if (ts.isIdentifier(declaration.name) && FLAGS.has(declaration.name.text)) {
            flags.push({ file: rel, binding: declaration.name.text, line: lineOf(declaration) });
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
  const exempt = new Set(EXEMPTIONS.map((row) => `${row.file}|${row.binding}`));
  for (const flag of flags) {
    if (exempt.has(`${flag.file}|${flag.binding}`) || exempt.has(`${flag.file}|*`)) continue;
    out.push(`${flag.file}:${flag.line}`);
  }
  out.push(...exemptionProblemsOf(EXEMPTIONS, flags));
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
