import { describe, expect, it } from 'vitest';
import type { ShellLongTaskRow } from '@dsh-workbench/shared';
import { longTaskArtifactsOf, longTaskOutputsOf } from '../long-task/long-task-artifacts';

const row = (patch: Partial<ShellLongTaskRow> = {}): ShellLongTaskRow => ({
  unit: 'fixture',
  id: 'run-1',
  workspace: '/repo',
  target: 'release',
  status: 'running',
  ...patch,
});

describe('产出：比相关链接多一层语义，去重与上限在调用点之外', () => {
  it('★ 名字、地址、摘要、补充各就各位；名字空的丢掉', () => {
    const out = longTaskArtifactsOf(
      row({
        artifacts: [
          { text: 'release-1.5.7.tar.gz', href: 'https://example.com/a.tgz', sha: 'sha256:aa', meta: '12.4 MB' },
          { text: '   ' },
        ],
      }),
    );
    expect(out).toEqual([
      { text: 'release-1.5.7.tar.gz', href: 'https://example.com/a.tgz', sha: 'sha256:aa', meta: '12.4 MB', key: 'https://example.com/a.tgz' },
    ]);
  });

  it('★★ 只认 http(s)：非法地址留名字、不留链接', () => {
    const out = longTaskArtifactsOf(row({ artifacts: [{ text: '本地包', href: 'file:///tmp/a.tgz', sha: 'sha256:bb' }] }));
    expect(out[0]?.href).toBeUndefined();
    expect(out[0]?.key).toBe('sha256:bb');
  });

  it('★★ 同一个 href / 同一个 sha 只留一条；超过三条截断', () => {
    const out = longTaskArtifactsOf(
      row({
        artifacts: [
          { text: 'a', href: 'https://example.com/a' },
          { text: 'a 再来一次', href: 'https://example.com/a' },
          { text: 'b', sha: 'sha256:cc' },
          { text: 'b 再来一次', sha: 'sha256:cc' },
          { text: 'c', href: 'https://example.com/c' },
          { text: 'd', href: 'https://example.com/d' },
        ],
      }),
    );
    expect(out.map((one) => one.text)).toEqual(['a', 'b', 'c']);
  });

  it('★ 卡片覆盖的产出排在模块声明的后面，照样去重', () => {
    const out = longTaskArtifactsOf(
      row({ artifacts: [{ text: 'a', href: 'https://example.com/a' }] }),
      [{ text: 'a 覆盖', href: 'https://example.com/a' }, { text: 'e', sha: 'sha256:ee' }],
    );
    expect(out.map((one) => one.text)).toEqual(['a', 'e']);
  });

  it('★★ 产出已经占了的地址，相关链接里不再重复出现', () => {
    const { artifacts, links } = longTaskOutputsOf(
      row({
        artifacts: [{ text: '报告', href: 'https://example.com/report' }],
        links: [
          { href: 'https://example.com/report', text: '报告' },
          { href: 'https://example.com/log', text: '构建日志' },
        ],
      }),
    );
    expect(artifacts.map((one) => one.text)).toEqual(['报告']);
    expect(links?.map((one) => one.text)).toEqual(['构建日志']);
  });

  it('★ 一条产出都没有时，链接原样返回（不因为这次改动丢东西）', () => {
    const { artifacts, links } = longTaskOutputsOf(
      row({ links: [{ href: 'https://example.com/log', text: '构建日志' }] }),
    );
    expect(artifacts).toEqual([]);
    expect(links?.map((one) => one.text)).toEqual(['构建日志']);
  });
});
