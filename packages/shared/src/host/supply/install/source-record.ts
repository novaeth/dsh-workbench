import { asRecord } from '../../../contract/guards.js';
import { writeTextFile } from '../../runtime/fs/fs-write.js';
import { readJsonObject } from '../../runtime/fs/read-json.js';

export type PackageRecords = Readonly<Record<string, Readonly<Record<string, unknown>>>>;

export function readPackageRecords(file: string): PackageRecords {
  const packages = asRecord(readJsonObject(file)?.packages);
  if (packages === undefined) return {};
  const found: Record<string, Readonly<Record<string, unknown>>> = {};
  for (const [pkg, value] of Object.entries(packages)) {
    const record = asRecord(value);
    if (pkg === '' || record === undefined) continue;
    found[pkg] = record;
  }
  return found;
}

export function writePackageRecords(
  file: string,
  version: number,
  packages: Readonly<Record<string, unknown>>,
): void {
  writeTextFile(file, `${JSON.stringify({ version, packages }, null, 2)}\n`, { mode: 0o600 });
}
