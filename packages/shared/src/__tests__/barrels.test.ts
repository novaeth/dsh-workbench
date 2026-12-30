import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const PACKAGE_ROOT = fileURLToPath(new URL('../..', import.meta.url));
const SCRIPT = join(PACKAGE_ROOT, 'scripts', 'barrels.mjs');
const temps: string[] = [];

afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempRoot(): string {
  const dir = mkdtempSync(join(tmpdir(), 'wb-barrels-'));
  temps.push(dir);
  cpSync(join(PACKAGE_ROOT, 'src'), join(dir, 'src'), { recursive: true });
  return dir;
}

function runBarrels(root: string, publicNames?: string): { readonly ok: boolean; readonly stderr: string } {
  const env: NodeJS.ProcessEnv = { ...process.env, WB_SHARED_BARRELS_ROOT: root };
  if (publicNames !== undefined) env.WB_SHARED_BARRELS_PUBLIC = publicNames;
  try {
    execFileSync(process.execPath, [SCRIPT, '--check'], { cwd: PACKAGE_ROOT, env, stdio: 'pipe' });
    return { ok: true, stderr: '' };
  } catch (error) {
    const stderr = (error as { readonly stderr?: Buffer | string }).stderr;
    return { ok: false, stderr: stderr === undefined ? '' : String(stderr) };
  }
}

describe('shared barrel 生成器', () => {
  it('重名守卫能看见 export 形式的同名导出', () => {
    const dir = tempRoot();
    writeFileSync(join(dir, 'src', 'host', 'dup-a.ts'), 'export const DuplicateThing = 1;\n');
    writeFileSync(join(dir, 'src', 'host', 'dup-b.ts'), 'export const DuplicateThing = 1;\n');
    const result = runBarrels(dir);
    expect(result.ok).toBe(false);
    expect(result.stderr).toContain('重名导出 DuplicateThing');
  });

  it('公开名单里的名字在 /host 里不存在时报错', () => {
    const result = runBarrels(PACKAGE_ROOT, 'NopeMissingName');
    expect(result.ok).toBe(false);
    expect(result.stderr).toContain('NopeMissingName');
  });

  it('重名守卫能看见 export { … } 形式的同名导出', () => {
    const dir = tempRoot();
    writeFileSync(join(dir, 'src', 'host', 'dup-a.ts'), 'const ExportedThing = 1;\nexport { ExportedThing };\n');
    writeFileSync(join(dir, 'src', 'host', 'dup-b.ts'), 'const ExportedThing = 2;\nexport { ExportedThing };\n');
    const result = runBarrels(dir);
    expect(result.ok).toBe(false);
    expect(result.stderr).toContain('重名导出 ExportedThing');
  });

  it('/host 只导出公开名单，内部入口按域各导出一份仓内实现', () => {
    const source = readFileSync(join(PACKAGE_ROOT, 'src', 'host.ts'), 'utf8');
    const names = [...source.matchAll(/^export (?:type )?\{ ([A-Za-z_$][A-Za-z0-9_$]*) \} from /gm)].map((one) => one[1]);
    const manifest = JSON.parse(
      execFileSync(
        process.execPath,
        [
          '--input-type=module',
          '-e',
          "import { PUBLIC_HOST_NAMES } from './scripts/host-public.mjs'; process.stdout.write(JSON.stringify(PUBLIC_HOST_NAMES));",
        ],
        { cwd: PACKAGE_ROOT, encoding: 'utf8' },
      ),
    ) as string[];
    expect([...names].sort()).toEqual([...manifest].sort());
    const internal = readFileSync(join(PACKAGE_ROOT, 'src', 'host-internal', 'supply.ts'), 'utf8');
    expect(internal).toContain("export * from '../host/supply/install/lib-capabilities.js';");
  });
});
