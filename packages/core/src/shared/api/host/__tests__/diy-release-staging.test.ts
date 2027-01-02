import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { workspaceKey } from '@dsh-workbench/shared/host-internal/runtime';
import { afterEach, describe, expect, it } from 'vitest';
import {
  acquireReleaseLock,
  adoptTarballFile,
  cleanupStaging,
  journalFileOf,
  releaseReleaseLock,
  releaseLockPathOf,
  mirrorJournal,
  prepareStaging,
  releaseJournalOf,
  stagingDirOf,
} from '../diy-recon/diy-release-staging';

const made: string[] = [];
const previous = process.env.DSH_WORKBENCH_HOME;

afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
  if (previous === undefined) delete process.env.DSH_WORKBENCH_HOME;
  else process.env.DSH_WORKBENCH_HOME = previous;
});

function tempHome(): string {
  const home = mkdtempSync(join(tmpdir(), 'wb-staging-home-'));
  made.push(home);
  return home;
}

describe('diy-release-staging', () => {
  it('staging 目录按 unit 收敛，resume 时不清空', () => {
    const raw = `acme/thing-${String(Date.now())}`;
    const dir = stagingDirOf(raw, 'team', '/w/repo');
    const fresh = prepareStaging(raw, 'team', '/w/repo', false);
    expect(fresh).toBe(dir);
    expect(dir.startsWith(join(tmpdir(), 'dsh-wb-release', workspaceKey('/w/repo')))).toBe(true);
    expect(dir.includes('acme-thing')).toBe(true);
    const marker = join(fresh, 'marker.txt');
    writeFileSync(marker, 'x');
    expect(prepareStaging(raw, 'team', '/w/repo', true)).toBe(dir);
    expect(existsSync(marker)).toBe(true);
    cleanupStaging(raw, 'team', '/w/repo');
    expect(existsSync(dir)).toBe(false);
  });

  it('staging 被清掉后 resume：从运行时根的记录兜底，不丢可续跑的那一份', () => {
    const home = tempHome();
    process.env.DSH_WORKBENCH_HOME = home;
    const unit = `resume-${String(Date.now())}`;
    const mirrored = join(home, 'releases', `${unit}.json`);
    mkdirSync(dirname(mirrored), { recursive: true });
    writeFileSync(mirrored, JSON.stringify({ run: { state: 'running', phase: 'workspace' } }));
    cleanupStaging(unit, 'team', '/w/repo');
    const staging = prepareStaging(unit, 'team', '/w/repo', true);
    made.push(staging);
    const seeded = JSON.parse(readFileSync(journalFileOf(staging, unit), 'utf8')) as { run: { state: string } };
    expect(seeded.run.state).toBe('running');
    cleanupStaging(unit, 'team', '/w/repo');
  });

  it('发布记录能读出时间与包名；缺失或坏文件不抛', () => {
    const home = tempHome();
    process.env.DSH_WORKBENCH_HOME = home;
    const unit = 'coding-missions';
    const file = join(home, 'releases', unit + '.json');
    const at = '2026-12-18T06:45:27.331Z';
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ at, name: '@dsh-workbench/module-coding-missions' }));
    expect(releaseJournalOf(unit)).toEqual({ at: Date.parse(at), name: '@dsh-workbench/module-coding-missions' });
    writeFileSync(file, '{not json');
    expect(releaseJournalOf(unit)).toBeUndefined();
    expect(releaseJournalOf('missing-unit')).toBeUndefined();
    writeFileSync(file, JSON.stringify({ at, name: 42 }));
    expect(releaseJournalOf(unit)).toBeUndefined();
  });

  it('staging 里已经有 journal：resume 不拿镜像记录盖掉它', () => {
    const home = tempHome();
    process.env.DSH_WORKBENCH_HOME = home;
    const unit = `resume-keep-${String(Date.now())}`;
    const mirrored = join(home, 'releases', `${unit}.json`);
    mkdirSync(dirname(mirrored), { recursive: true });
    writeFileSync(mirrored, JSON.stringify({ run: { state: 'done' } }));
    const staging = prepareStaging(unit, 'team', '/w/repo', false);
    made.push(staging);
    mkdirSync(dirname(journalFileOf(staging, unit)), { recursive: true });
    writeFileSync(journalFileOf(staging, unit), JSON.stringify({ run: { state: 'interrupted' } }));
    prepareStaging(unit, 'team', '/w/repo', true);
    const kept = JSON.parse(readFileSync(journalFileOf(staging, unit), 'utf8')) as { run: { state: string } };
    expect(kept.run.state).toBe('interrupted');
    cleanupStaging(unit, 'team', '/w/repo');
  });

  it('journal 从 staging 镜像回运行时根', () => {
    const home = tempHome();
    process.env.DSH_WORKBENCH_HOME = home;
    const unit = `demo-${String(Date.now())}`;
    const staging = prepareStaging(unit, 'team', '/w/repo', false);
    made.push(staging);
    const journal = journalFileOf(staging, unit);
    mkdirSync(dirname(journal), { recursive: true });
    writeFileSync(journal, JSON.stringify({ state: 'done' }));
    mirrorJournal(staging, unit);
    const mirrored = JSON.parse(readFileSync(join(home, 'releases', `${unit}.json`), 'utf8')) as { state: string };
    expect(mirrored.state).toBe('done');
  });

  it('staging 按工作区与出口分片：同模块不同工作区 / 不同出口互不影响', () => {
    const one = prepareStaging('demo', 'team', '/w/one', false);
    const two = prepareStaging('demo', 'team', '/w/two', false);
    const market = prepareStaging('demo', 'market', '/w/one', false);
    expect(new Set([one, two, market]).size).toBe(3);
    made.push(one, two, market);
    cleanupStaging('demo', 'team', '/w/one');
    expect(existsSync(one)).toBe(false);
    expect(existsSync(two)).toBe(true);
    expect(existsSync(market)).toBe(true);
    cleanupStaging('demo', 'team', '/w/two');
    cleanupStaging('demo', 'market', '/w/one');
  });

  it('只采纳根内的常规文件：穿越、符号链接、根外路径都拒绝，且不删来源', () => {
    const home = tempHome();
    process.env.DSH_WORKBENCH_HOME = home;
    const outside = mkdtempSync(join(tmpdir(), 'wb-outside-'));
    made.push(outside);
    const outsideFile = join(outside, 'x.tgz');
    writeFileSync(outsideFile, 'x');
    expect(adoptTarballFile(outsideFile, 'demo')).toBeUndefined();

    const dir = join(home, 'artifacts', 'demo');
    mkdirSync(dir, { recursive: true });
    const link = join(dir, 'link.tgz');
    symlinkSync(outsideFile, link);
    expect(adoptTarballFile(link, 'demo')).toBeUndefined();

    const real = join(dir, 'ok.tgz');
    writeFileSync(real, 'ok');
    expect(adoptTarballFile(real, 'demo')).toBe(real);
    expect(existsSync(real)).toBe(true);
    expect(existsSync(outsideFile)).toBe(true);
  });

  it('发布锁：第二个拿不到；释放后可再拿；别人的 nonce 不删', () => {
    const home = tempHome();
    process.env.DSH_WORKBENCH_HOME = home;
    const first = acquireReleaseLock('demo', 'team', '/w/lock');
    expect(first).toBeDefined();
    expect(acquireReleaseLock('demo', 'team', '/w/lock')).toBeUndefined();
    const path = releaseLockPathOf('demo', 'team', '/w/lock');
    expect(existsSync(path)).toBe(true);

    releaseReleaseLock({ path, nonce: 'not-mine' });
    expect(existsSync(path)).toBe(true);
    releaseReleaseLock(first);
    expect(existsSync(path)).toBe(false);
    const again = acquireReleaseLock('demo', 'team', '/w/lock');
    expect(again).toBeDefined();
    releaseReleaseLock(again);
  });

  it('发布锁：过期按 at 判、坏 JSON 不 fail-open', () => {
    const home = tempHome();
    process.env.DSH_WORKBENCH_HOME = home;
    const path = releaseLockPathOf('demo', 'team', '/w/stale');
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify({ pid: 999, nonce: 'old', at: Date.now() - 60 * 60 * 1000 }));
    const taken = acquireReleaseLock('demo', 'team', '/w/stale');
    expect(taken).toBeDefined();
    releaseReleaseLock(taken);

    writeFileSync(path, '{"pid":1');
    expect(acquireReleaseLock('demo', 'team', '/w/stale')).toBeUndefined();
    rmSync(path, { force: true });
  });

  it('产物从临时目录搬回 artifacts，缺文件时不动', () => {
    const home = tempHome();
    process.env.DSH_WORKBENCH_HOME = home;
    const unit = 'hello';
    const staging = prepareStaging(unit, 'team', '/w/repo', false);
    made.push(staging);
    const file = join(staging, 'hello-1.0.0.tgz');
    writeFileSync(file, 'tgz');
    const dest = adoptTarballFile(file, unit);
    expect(dest).toBe(join(home, 'artifacts', unit, 'hello-1.0.0.tgz'));
    expect(existsSync(dest ?? '')).toBe(true);
    expect(existsSync(file)).toBe(true);
    expect(adoptTarballFile(join(staging, 'missing.tgz'), unit)).toBeUndefined();
  });
});
