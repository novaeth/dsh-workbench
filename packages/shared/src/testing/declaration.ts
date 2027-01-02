import { fileURLToPath } from 'node:url';
import type { UnitManifest } from '../contract/unit.js';
import { asRecord } from '../contract/guards.js';
import { readDeclaration } from '../contract/unit/unit-declaration.js';
import { readJsonAttempt } from '../host/runtime/fs/read-json.js';

export function declarationOfPackage(pkg: string, packageJson: URL | string): UnitManifest {
  const at = typeof packageJson === 'string' ? packageJson : fileURLToPath(packageJson);
  const attempt = readJsonAttempt(at);
  if (!attempt.ok) {
    throw new Error(`${pkg}: 读不动 ${at} —— ${String(attempt.error)}`, { cause: attempt.error });
  }
  const declared = asRecord(asRecord(attempt.value)?.['dsh'])?.['workbench'];
  const read = readDeclaration(pkg, declared);
  if (read.manifest === undefined) {
    throw new Error(`${pkg} 的 dsh.workbench 读不出来：${read.problems.join('；')}`);
  }
  return read.manifest;
}
