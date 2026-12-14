import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CLEANED = ['dist', 'client.js'];

function gitignored(root, entry) {
  const file = join(root, '.gitignore');
  if (!existsSync(file)) return false;
  const names = new Set([entry, `${entry}/`, `/${entry}`, `/${entry}/`]);
  return readFileSync(file, 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .some((line) => names.has(line));
}

export function prepareCleanBuild(root) {
  const dir = mkdtempSync(join(tmpdir(), 'wb-gate-clean-'));
  const moved = [];
  for (const entry of CLEANED) {
    const from = join(root, entry);
    if (!existsSync(from) || !gitignored(root, entry)) continue;
    cpSync(from, join(dir, entry), { recursive: true });
    rmSync(from, { recursive: true, force: true });
    moved.push(entry);
  }
  return {
    moved,
    restore() {
      for (const entry of moved) {
        const to = join(root, entry);
        rmSync(to, { recursive: true, force: true });
        cpSync(join(dir, entry), to, { recursive: true });
      }
      rmSync(dir, { recursive: true, force: true });
    },
    done() {
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
