import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { PACKAGES_DIR, manifestOf, runCheck } from './lib.mjs';

export function source(text) {
  const lines = text.split('\n');
  const indent = Math.min(
    ...lines
      .filter((line) => line.trim() !== '')
      .map((line) => line.length - line.trimStart().length),
  );
  return lines
    .map((line) => line.slice(indent))
    .join('\n')
    .replace(/^\n/, '');
}

function fixtureCheckOf(entry) {
  const { title, prefix, files = {}, dirs = ['src'], unit, manifestOptions, tailLines = 4 } = entry;
  return {
    title,
    run(_ctx, report) {
      const probe = mkdtempSync(join(PACKAGES_DIR, prefix));
      const paths = Object.fromEntries(
        Object.entries(files).map(([name, path]) => [name, join(probe, path)]),
      );
      const tail = (out) => out.trim().split('\n').slice(-tailLines).join(' | ');
      const problems = [];
      let reported = false;
      const reportOnce = (...args) => {
        reported = true;
        return report(...args);
      };
      const run = () => runCheck(probe, 'style');
      try {
        for (const dir of dirs) mkdirSync(join(probe, dir), { recursive: true });
        if (unit !== undefined) {
          writeFileSync(join(probe, 'package.json'), manifestOf(unit, manifestOptions));
        }
        entry.body({ probe, tail, problems, report: reportOnce, run, title, ...paths });
      } finally {
        rmSync(probe, { recursive: true, force: true });
      }
      if (reported) return;
      report(title, problems.length === 0, problems.join(' · '));
    },
  };
}

export function styleCheck(title, prefix, body, options = {}) {
  const { files = { client: 'src/client.tsx' }, dirs, tailLines, manifest = true } = options;
  return fixtureCheckOf({
    title,
    prefix,
    files,
    dirs,
    tailLines,
    body,
    unit: manifest ? `demo-${prefix.slice(1, -1)}` : undefined,
  });
}
