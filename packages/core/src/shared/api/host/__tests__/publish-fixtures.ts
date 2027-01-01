import { join } from 'node:path';
import type { MarketIndex, MarketSourceConfig } from '@dsh-workbench/shared/contract/protocol/market-index';
import type { GitRunner } from '../git/git-process';

export const SOURCE: MarketSourceConfig = {
  id: 'team',
  label: '团队',
  kind: 'git',
  url: 'https://git.example/market.git',
  policy: 'artifacts-in-repo',
};

export function snapshotOf(sources: readonly MarketSourceConfig[], selected: string | null) {
  return { payload: { sources, selected, transports: {} }, readable: true, problems: [], file: '/wb/sources.json' };
}

export function indexWithAuthor(author: string): MarketIndex {
  return {
    format: 1,
    plugins: [{ name: '@t/demo', author, versions: [{ version: '1.0.0', source: { type: 'npm' } }] }],
  };
}

export function gitOf(replies: Readonly<Record<string, string>>): { run: GitRunner; calls: string[] } {
  const calls: string[] = [];
  const run: GitRunner = async (args) => {
    const key = args.join(' ');
    calls.push(key);
    const stdout = replies[key] ?? '';
    return { exitCode: stdout === '' ? 1 : 0, stdout, stderr: '', timedOut: false };
  };
  return { run, calls };
}

export const modulesOf = () => [{ unit: 'demo', dir: join('/w', 'demo') }];

export const manifestOf = (author?: string) =>
  JSON.stringify({
    name: '@t/demo',
    version: '1.0.0',
    ...(author === undefined ? {} : { author }),
  });
