import { describe, expect, it } from 'vitest';
import {
  GIT_URL_PROBLEM,
  gitUrlOk,
  httpUrlProblem,
  sameSourceUrl,
  sourceFromUrl,
  sourceLabelTailOf,
  sourceTransportOf,
  urlCarriesCredential,
} from '../market-source-address.js';

describe('sourceFromUrl：索引源地址矩阵', () => {
  it('http / https 索引按 hostname 起名，.git 结尾归 git 并按末段起名、去尾斜杠', () => {
    expect(sourceFromUrl('https://r.example/market.json')).toEqual({
      ok: true,
      source: { id: '', label: 'r.example', kind: 'http', url: 'https://r.example/market.json' },
    });
    expect(sourceFromUrl('http://r.example/market.json')).toEqual({
      ok: true,
      source: { id: '', label: 'r.example', kind: 'http', url: 'http://r.example/market.json' },
    });
    expect(sourceFromUrl('https://r.example/market.git/')).toEqual({
      ok: true,
      source: { id: '', label: 'market', kind: 'git', url: 'https://r.example/market.git' },
    });
    expect(sourceFromUrl('https://git.example/team/group/market-test.git')).toEqual({
      ok: true,
      source: { id: '', label: 'market-test', kind: 'git', url: 'https://git.example/team/group/market-test.git' },
    });
    expect(sourceFromUrl('http://r.example/market.git')).toEqual({
      ok: true,
      source: { id: '', label: 'market', kind: 'git', url: 'http://r.example/market.git' },
    });
    expect(sourceFromUrl('https://r.example/')).toEqual({
      ok: true,
      source: { id: '', label: 'r.example', kind: 'http', url: 'https://r.example' },
    });
    expect(sourceFromUrl('  https://r.example/market.json  ')).toEqual({
      ok: true,
      source: { id: '', label: 'r.example', kind: 'http', url: 'https://r.example/market.json' },
    });
  });

  it('ssh / git+ssh / scp 都归 git，末段去 .git 起名', () => {
    expect(sourceFromUrl('git@git.example:wb/market.git')).toEqual({
      ok: true,
      source: { id: '', label: 'market', kind: 'git', url: 'git@git.example:wb/market.git' },
    });
    expect(sourceFromUrl('ssh://git@git.example/wb/market.git')).toEqual({
      ok: true,
      source: { id: '', label: 'market', kind: 'git', url: 'ssh://git@git.example/wb/market.git' },
    });
    expect(sourceFromUrl('git+ssh://git@git.example/wb/market.git')).toEqual({
      ok: true,
      source: { id: '', label: 'market', kind: 'git', url: 'git+ssh://git@git.example/wb/market.git' },
    });
    expect(sourceFromUrl('ssh://git@git.example:2222/wb/market.git')).toEqual({
      ok: true,
      source: { id: '', label: 'market', kind: 'git', url: 'ssh://git@git.example:2222/wb/market.git' },
    });
    expect(sourceFromUrl('deploy@git.example:wb/market.git')).toEqual({
      ok: true,
      source: { id: '', label: 'market', kind: 'git', url: 'deploy@git.example:wb/market.git' },
    });
  });

  it('拒 git://、ftp://、query / fragment、凭据与空串', () => {
    for (const url of [
      'git://git.example/wb/market.git',
      'ftp://r.example/market.json',
      'https://r.example/market.json?x=1',
      'https://r.example/market.json#v2',
      'git@git.example:wb/market.git?ref=x',
      'ssh://git@git.example/wb/market.git#v2',
      'https://user@r.example/market.json',
      'https://user:pass@r.example/market.json',
      'https://token@r.example/market.json',
      'ssh://user:pass@git.example/wb/market.git',
      'ssh://git:token@git.example/wb/market.git',
      'user:pass@git.example:wb/market.git',
      '',
      '   ',
      'https://',
      'ssh://',
    ]) {
      expect(sourceFromUrl(url), url).toEqual({ ok: false });
    }
  });
});

describe('gitUrlOk 与 httpUrlProblem', () => {
  it('git 地址收 http / https / ssh / git+ssh / scp，拒 git://、query 与凭据', () => {
    for (const url of [
      'https://host/a.git',
      'http://host/a.git',
      'http://host/index.json',
      'ssh://git@host/wb/market.git',
      'git+ssh://git@host/wb/market.git',
      'ssh://git@host:2222/a/b.git',
      'ssh://deploy@host/a.git',
      'git@gitlab.com:a/b.git',
      'deploy@host:a/b.git',
      '  https://host/a.git  ',
    ]) {
      expect(gitUrlOk(url), url).toBe(true);
    }
    for (const url of [
      '',
      'git://host/a/b.git',
      'ftp://host/a.git',
      'https://host/a.git?x=1',
      'https://host/a.git#main',
      'git@host:a.git?ref=x',
      'git@host:a.git#main',
      'https://user@host/a.git',
      'https://user:pass@host/a.git',
      'ssh://git:token@host/a.git',
      'user:pass@host:a.git',
      'https://',
    ]) {
      expect(gitUrlOk(url), url).toBe(false);
    }
  });

  it('http 索引地址的 4 句拒绝文案原样', () => {
    expect(httpUrlProblem('https://host/index.json')).toBeUndefined();
    expect(httpUrlProblem('http://host:8080/index.json')).toBeUndefined();
    expect(httpUrlProblem('not a url')).toBe('不是合法 URL');
    expect(httpUrlProblem('ftp://host/index.json')).toBe('只收 http / https');
    expect(httpUrlProblem('https://user@host/index.json')).toBe('URL 不能带凭据');
    expect(httpUrlProblem('https://user:pass@host/index.json')).toBe('URL 不能带凭据');
    expect(httpUrlProblem('https://host/index.json?x=1')).toBe('URL 不能带 query / fragment');
    expect(httpUrlProblem('https://host/index.json#v2')).toBe('URL 不能带 query / fragment');
  });

  it('凭据判法：http(s) 带 user / password 算，user:pass@ 一律算，ssh / scp 的 git@ 不算', () => {
    for (const url of [
      'https://user@host/a.git',
      'https://user:pass@host/a.git',
      'http://user@host/a',
      'ssh://git:token@host/a.git',
      'git+ssh://git:token@host/a.git',
      'user:pass@host:a.git',
    ]) {
      expect(urlCarriesCredential(url), url).toBe(true);
    }
    for (const url of [
      'https://host/a.git',
      'ssh://git@host/a.git',
      'git+ssh://git@host/a.git',
      'git@host:a.git',
      'deploy@host:a.git',
      'ssh://deploy@host/a.git',
      '',
    ]) {
      expect(urlCarriesCredential(url), url).toBe(false);
    }
  });

  it('git 拒绝文案只有一份', () => {
    expect(GIT_URL_PROBLEM).toBe('git 地址不合格（只收 http / https / ssh / scp 形式，且不能带凭据）');
  });
});

describe('sourceLabelTailOf 与 sourceTransportOf：显示标签与协议同源', () => {
  it('尾段：去掉尾斜杠、按 / 与 : 切末段、去 .git；空串回空串', () => {
    expect(sourceLabelTailOf('https://git.example/wb/repo.git')).toBe('repo');
    expect(sourceLabelTailOf('https://git.example/wb/repo.git/')).toBe('repo');
    expect(sourceLabelTailOf('https://git.example/wb/repo.git///')).toBe('repo');
    expect(sourceLabelTailOf('https://r.example/market.json')).toBe('market.json');
    expect(sourceLabelTailOf('git@git.example:wb/market.git')).toBe('market');
    expect(sourceLabelTailOf('ssh://git@git.example/wb/market.git/')).toBe('market');
    expect(sourceLabelTailOf('https://r.example/')).toBe('r.example');
    expect(sourceLabelTailOf('')).toBe('');
  });

  it('传输协议表：https / http / scp 与 ssh 系 / git:// 各一格，其它为空', () => {
    const cases: readonly (readonly [string, string])[] = [
      ['https://git.example/wb/repo.git', 'https'],
      ['http://r.example/market.json', 'http'],
      ['git@git.example:wb/repo.git', 'ssh'],
      ['deploy@git.example:wb/repo.git', 'ssh'],
      ['ssh://git@git.example/wb/repo.git', 'ssh'],
      ['git+ssh://git@git.example/wb/repo.git', 'ssh'],
      ['git://git.example/wb/repo.git', 'git'],
      ['ftp://git.example/wb/repo.git', ''],
      ['file:///tmp/repo.git', ''],
      ['', ''],
    ];
    for (const [url, transport] of cases) expect(sourceTransportOf(url), url).toBe(transport);
  });
});

describe('sameSourceUrl：按规范地址比', () => {
  it('同一仓库的不同传输 / host 大小写 / 尾斜杠 / 默认端口算同源', () => {
    expect(sameSourceUrl('git@host:a.git', 'https://host/a.git')).toBe(true);
    expect(sameSourceUrl('git@host:a.git', 'ssh://git@host/a.git')).toBe(true);
    expect(sameSourceUrl('git+ssh://git@host/a.git', 'https://host/a.git')).toBe(true);
    expect(sameSourceUrl('git+https://host/a.git', 'https://host/a.git')).toBe(true);
    expect(sameSourceUrl('ssh://git@host:22/a.git', 'git@host:a.git')).toBe(true);
    expect(sameSourceUrl('https://HOST/a.git/', 'git@host:a.git')).toBe(true);
    expect(sameSourceUrl('  git@host:a.git  ', 'https://host/a.git')).toBe(true);
  });

  it('ssh / scp / git+ 写法与 https 同源；没有 .git 的路径不算 git 形态', () => {
    expect(sameSourceUrl('git@host:a/b.git', 'https://host/a/b.git')).toBe(true);
    expect(sameSourceUrl('git+ssh://git@host/a/b.git', 'https://host/a/b.git')).toBe(true);
    expect(sameSourceUrl('ssh://git@host/a/b.git', 'https://host/a/b.git')).toBe(true);
    expect(sameSourceUrl('git+https://host/a/b.git', 'https://host/a/b.git')).toBe(true);
    expect(sameSourceUrl('https://host/a/b/', 'https://host/a/b.git')).toBe(false);
    expect(sameSourceUrl('git+https://host:443/a/b.git', 'https://host/a/b.git')).toBe(true);
  });

  it('不同仓库 / 不同端口 / http 与 https 索引算不同源', () => {
    expect(sameSourceUrl('https://host/a.git', 'https://host/b.git')).toBe(false);
    expect(sameSourceUrl('https://host:8443/a.git', 'https://host/a.git')).toBe(false);
    expect(sameSourceUrl('http://r.example/market.json', 'https://r.example/market.json')).toBe(false);
    expect(sameSourceUrl('https://r.example/a.json', 'https://r.example/b.json')).toBe(false);
    expect(sameSourceUrl('https://host/a', 'git@host:a.git')).toBe(false);
  });

  it('http 索引按归一 URL 比：去尾斜杠、host 大小写不敏感', () => {
    expect(sameSourceUrl('https://r.example/market.json', 'https://r.example/market.json/')).toBe(true);
    expect(sameSourceUrl('https://R.Example/market.json', 'https://r.example/market.json')).toBe(true);
    expect(sameSourceUrl('https://r.example/Market.json', 'https://r.example/market.json')).toBe(false);
  });
});
