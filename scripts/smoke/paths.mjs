import { existsSync, lstatSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createReporter, loadHost } from './harness.mjs';
import { pathsVerdict } from './decisions/paths.mjs';

const host = await loadHost();
const { check, finish } = createReporter();
const WORK = mkdtempSync(join(tmpdir(), 'dsh-paths-'));
const ROOT = join(WORK, '目录 空格');
const FILE = join(ROOT, '子 目录', '说明 文件.txt');

try {
  host.writeTextFile(FILE, '中文 and spaces\n');
  const text = readFileSync(FILE, 'utf8');
  const parentIsDir = statSync(join(ROOT, '子 目录')).isDirectory();

  const target = join(WORK, 'target dir');
  host.ensureDir(target);
  host.writeTextFile(join(target, 'a.txt'), 'a');
  const link = join(WORK, 'link dir');
  host.linkDir(target, link);
  const linkText = readFileSync(join(link, 'a.txt'), 'utf8');
  const linkIsSymbolic = lstatSync(link).isSymbolicLink();
  const linkPointsTarget = realpathSync(link) === realpathSync(target);

  host.removePath(link);
  const linkRemoved = !existsSync(link);
  const targetFileExists = existsSync(join(target, 'a.txt'));
  for (const item of pathsVerdict({ text, parentIsDir, linkText, linkIsSymbolic, linkPointsTarget, linkRemoved, targetFileExists })) {
    check(item.name, item.ok, item.detail ?? '');
  }
} finally {
  rmSync(WORK, { recursive: true, force: true });
}

finish();
