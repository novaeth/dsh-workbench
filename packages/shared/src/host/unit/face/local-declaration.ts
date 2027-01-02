import path from 'node:path';
import { localDirOf } from '../../data/spec.js';
export { localDirOf };
import { asRecord } from '../../../contract/guards.js';
import { readJsonObject } from '../../runtime/fs/read-json.js';
import { declarationProblemsOf } from '../../../contract/unit/unit-declaration.js';

export function packageManifestOf(dir: string): Readonly<Record<string, unknown>> | undefined {
  return readJsonObject(path.join(dir, 'package.json'));
}

export function dshRecordOf(dir: string): unknown | undefined {
  return packageManifestOf(dir)?.dsh;
}

export function packageNameOf(dir: string): string | undefined {
  const name = packageManifestOf(dir)?.name;
  return typeof name === 'string' && name.trim() !== '' ? name.trim() : undefined;
}

export function pathDeclarationOf(spec: string): unknown | undefined {
  const dir = localDirOf(spec);
  return dir === undefined ? undefined : asRecord(dshRecordOf(dir))?.workbench;
}

export function declarationRefusalOf(name: string, raw: unknown): readonly string[] {
  if (raw === undefined) return [];
  return declarationProblemsOf(name, raw);
}
