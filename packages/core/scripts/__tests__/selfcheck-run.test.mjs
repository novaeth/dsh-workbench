import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

const RUNNER = fileURLToPath(new URL('../../../module-tools/scripts/selfcheck/selfcheck-run.mjs', import.meta.url));

function entryOf(checksBody) {
  return [
    `import { runSelfcheck } from ${JSON.stringify(pathToFileURL(RUNNER).href)};`,
    `const checks = [${checksBody}];`,
    "await runSelfcheck({ modules: [{ checks }], ctx: () => ({}), self: import.meta.url });",
    '',
  ].join('\n');
}

function runEntry(checksBody, args) {
  const dir = mkdtempSync(join(tmpdir(), 'wb-selfcheck-'));
  const entry = join(dir, 'entry.mjs');
  writeFileSync(entry, entryOf(checksBody));
  try {
    return spawnSync(process.execPath, [entry, ...args], { encoding: 'utf8' });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const PASS_A = "{ title: 'a', run: (_ctx, report) => report('a', true, 'ok') }";
const PASS_B = "{ title: 'b', run: (_ctx, report) => report('b', true, 'ok') }";
const PASS_C = "{ title: 'c', run: (_ctx, report) => report('c', true, 'ok') }";

describe('selfcheck-run 的分片协议', () => {
  it('--shards 2 把判据分到子进程，按行协议收回并汇总', () => {
    const out = runEntry([PASS_A, PASS_B, PASS_C].join(','), ['--shards', '2']);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain('✅ a — ok');
    expect(out.stdout).toContain('✅ b — ok');
    expect(out.stdout).toContain('✅ c — ok');
    expect(out.stdout).toContain('3/3 通过');
  });

  it('★ 子进程没发完 done 就退出 → 缺片告警并按失败退出', () => {
    const quit = "{ title: 'quit', run: () => { process.exit(0); } }";
    const out = runEntry([quit, PASS_B].join(','), ['--shards', '2']);
    expect(out.status).toBe(1);
    expect(out.stdout).toContain('1/2 通过 —— 失败：分片 1/2 中断');
  });

  it('--shard 格式不对 / 越界给退出码 2 与说明', () => {
    const bad = runEntry(PASS_A, ['--shard', 'oops']);
    expect(bad.status).toBe(2);
    expect(bad.stderr).toContain('--shard 要写成 <第几片>/<共几片>');
    const over = runEntry(PASS_A, ['--shard', '2/2']);
    expect(over.status).toBe(2);
    expect(over.stderr).toContain('越界');
  });

  it('--only / --tag 没有命中时退出码 2', () => {
    const out = runEntry(PASS_A, ['--only', '不存在的标题']);
    expect(out.status).toBe(2);
    expect(out.stderr).toContain('没有判据匹配筛选条件');
  });
});
