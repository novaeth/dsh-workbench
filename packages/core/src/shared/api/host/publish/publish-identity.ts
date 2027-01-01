import { join } from 'node:path';
import { authorTextOf, publishedEntryOf } from '@dsh-workbench/shared/host-internal/supply';
import type { GitRunner } from '../git/git-process';
import { runGitProcess } from '../git/git-process';
import {
  resolveDeps,
  selectedGitSource,
  type PublishReadinessDeps,
  type ResolvedDeps,
} from './publish-version';
import { logLineOf } from '@dsh-workbench/shared/host-internal/text';

export interface PublishModuleFact {
  readonly dir: string;
  readonly name: string;
  readonly author: string;
}

export function moduleManifestOf(
  root: string,
  unit: string,
  resolved: ResolvedDeps,
): { readonly dir: string; readonly record: Record<string, unknown> } | null {
  const found = resolved.modulesOf(root).find((one) => one.unit === unit);
  if (found === undefined) return null;
  const raw = resolved.readFile(join(found.dir, 'package.json'));
  if (raw === undefined) return null;
  let manifest: unknown;
  try {
    manifest = JSON.parse(raw);
  } catch (error) {
    console.warn(logLineOf('发布就绪：package.json 解析失败'), found.dir, error);
    return null;
  }
  if (typeof manifest !== 'object' || manifest === null) return null;
  return { dir: found.dir, record: manifest as Record<string, unknown> };
}

export function moduleFactOf(
  root: string | null | undefined,
  unit: string,
  deps: PublishReadinessDeps = {},
): PublishModuleFact | null {
  if (root === null || root === undefined || unit === '') return null;
  const resolved = resolveDeps(deps);
  const found = moduleManifestOf(root, unit, resolved);
  if (found === null) return null;
  return {
    dir: found.dir,
    name: typeof found.record['name'] === 'string' ? found.record['name'].trim() : '',
    author: authorTextOf(found.record),
  };
}

function siblingAuthorOf(root: string, unit: string, deps: PublishReadinessDeps): string | undefined {
  const resolved = resolveDeps(deps);
  const authors = new Set<string>();
  for (const module of resolved.modulesOf(root)) {
    if (module.unit === unit) continue;
    const raw = resolved.readFile(join(module.dir, 'package.json'));
    if (raw === undefined) continue;
    try {
      const manifest: unknown = JSON.parse(raw);
      if (typeof manifest !== 'object' || manifest === null) continue;
      const author = authorTextOf(manifest);
      if (author !== '') authors.add(author);
    } catch (error) {
      console.warn(logLineOf('发布就绪：同工坊清单解析失败'), module.dir, error);
      continue;
    }
  }
  return authors.size === 1 ? [...authors][0] : undefined;
}

export async function localGitIdentityOf(
  dir: string,
  runGit: GitRunner = runGitProcess,
): Promise<string | undefined> {
  const read = async (args: readonly string[]): Promise<string> => {
    try {
      const result = await runGit(args, { cwd: dir });
      return result.exitCode === 0 ? result.stdout.trim() : '';
    } catch (error) {
      console.warn(logLineOf('发布就绪：git 身份读取失败'), dir, error);
      return '';
    }
  };
  const name = await read(['config', 'user.name']);
  if (name === '') return undefined;
  const email = await read(['config', 'user.email']);
  return email === '' ? name : `${name} <${email}>`;
}

export async function lastCommitAuthorOf(
  dir: string,
  runGit: GitRunner = runGitProcess,
): Promise<string | undefined> {
  try {
    const result = await runGit(['log', '-1', '--format=%an <%ae>'], { cwd: dir });
    const author = result.exitCode === 0 ? result.stdout.trim() : '';
    return author === '' ? undefined : author;
  } catch (error) {
    console.warn(logLineOf('发布就绪：最近提交作者读取失败'), dir, error);
    return undefined;
  }
}

export async function inferredAuthorOf(
  root: string | null | undefined,
  unit: string,
  runGit: GitRunner = runGitProcess,
  deps: PublishReadinessDeps = {},
): Promise<string | undefined> {
  const resolved = resolveDeps(deps);
  const fact = moduleFactOf(root, unit, deps);
  if (fact === null) return undefined;
  if (fact.author !== '') return fact.author;
  const source = selectedGitSource(resolved.sourcesOf());
  if (source !== undefined && fact.name !== '') {
    const published = publishedEntryOf(resolved.marketOf(source).index, fact.name)?.author ?? '';
    if (published !== '') return published;
  }
  const sibling = root === null || root === undefined ? undefined : siblingAuthorOf(root, unit, deps);
  if (sibling !== undefined) return sibling;
  const local = await localGitIdentityOf(fact.dir, runGit);
  if (local !== undefined) return local;
  return lastCommitAuthorOf(fact.dir, runGit);
}
