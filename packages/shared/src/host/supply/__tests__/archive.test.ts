import { mkdtempSync, writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import AdmZip from 'adm-zip';
import { create } from 'tar';
import { describe, expect, it } from 'vitest';
import { archiveKindOf, pickArchiveEntry, readArchiveEntry } from '../npm/archive.js';

async function tarGzOf(files: Readonly<Record<string, string>>): Promise<Uint8Array> {
  const dir = mkdtempSync(join(tmpdir(), 'wb-archive-'));
  const src = join(dir, 'src');
  for (const [path, content] of Object.entries(files)) {
    const full = join(src, path);
    mkdirSync(join(full, '..'), { recursive: true });
    writeFileSync(full, content);
  }
  const archive = join(dir, 'out.tar.gz');
  await create({ gzip: true, file: archive, cwd: src }, Object.keys(files));
  return new Uint8Array(readFileSync(archive));
}

function zipOf(files: Readonly<Record<string, string>>): Uint8Array {
  const zip = new AdmZip();
  for (const [path, content] of Object.entries(files)) zip.addFile(path, Buffer.from(content));
  return new Uint8Array(zip.toBuffer());
}

describe('archiveKindOf：按名字认归档', () => {
  it('.zip / .tar.gz / .tgz 认得出，其它一律不认', () => {
    expect(archiveKindOf('gh_2.106.0_windows_amd64.zip')).toBe('zip');
    expect(archiveKindOf('gh_2.106.0_linux_amd64.tar.gz')).toBe('tar.gz');
    expect(archiveKindOf('tool.TGZ')).toBe('tar.gz');
    expect(archiveKindOf('gh_2.106.0_checksums.txt')).toBeUndefined();
    expect(archiveKindOf('gh_2.106.0_macOS_universal.pkg')).toBeUndefined();
  });
});

describe('pickArchiveEntry：声明的路径怎么对上归档里的那一条', () => {
  it('★ 完全相等优先；只有「唯一一层顶层目录」才剥掉它', () => {
    expect(pickArchiveEntry(['bin/gh'], 'bin/gh')).toBe('bin/gh');
    expect(pickArchiveEntry(['gh_2.106.0_macOS_arm64/bin/gh'], 'bin/gh')).toBe('gh_2.106.0_macOS_arm64/bin/gh');
    expect(pickArchiveEntry(['./bin/gh'], 'bin/gh')).toBe('./bin/gh');
  });

  it('★ 顶层目录不止一个、或前缀像但不是 => 一律不剥，不靠模糊匹配撞运气', () => {
    expect(pickArchiveEntry(['a/bin/gh', 'b/readme'], 'bin/gh')).toBeUndefined();
    expect(pickArchiveEntry(['a/b/bin/gh'], 'bin/gh')).toBeUndefined();
    expect(pickArchiveEntry(['bin/gh-docs'], 'bin/gh')).toBeUndefined();
    expect(pickArchiveEntry(['bin/gh', 'lib/bin/gh'], 'bin/gh')).toBe('bin/gh');
  });
});

describe('readArchiveEntry：从两种归档里取出同一个文件', () => {
  const files = {
    'gh_2.106.0_macOS_arm64/bin/gh': 'binary-body',
    'gh_2.106.0_macOS_arm64/share/man/gh.1': 'man-page',
  };

  it('★ .tar.gz：按声明的 bin 取出那一份', async () => {
    const got = await readArchiveEntry({ bytes: await tarGzOf(files), entry: 'bin/gh', kind: 'tar.gz' });

    expect(new TextDecoder().decode(got)).toBe('binary-body');
  });

  it('★ .zip：同样的声明取出同一份（两种归档一个口径）', async () => {
    const got = await readArchiveEntry({ bytes: zipOf(files), entry: 'bin/gh', kind: 'zip' });

    expect(new TextDecoder().decode(got)).toBe('binary-body');
  });

  it('★ 归档里没有声明的那个文件 → undefined（调用方据此报「装上了但没这个文件」）', async () => {
    expect(await readArchiveEntry({ bytes: zipOf(files), entry: 'bin/ghx', kind: 'zip' })).toBeUndefined();
    expect(
      await readArchiveEntry({ bytes: await tarGzOf(files), entry: 'bin/ghx', kind: 'tar.gz' }),
    ).toBeUndefined();
  });
});
