import {
  LONG_TASK_ARTIFACT_MAX,
  type LongTaskArtifact,
  type ShellLongTaskRow,
} from '@dsh-workbench/shared';
import { longTaskLinksOf, longTaskUrlOf, type LongTaskViewLink } from './long-task-links';

export interface LongTaskViewArtifact {
  readonly text: string;
  readonly href: string | undefined;
  readonly sha: string | undefined;
  readonly meta: string | undefined;
  readonly key: string;
}

export interface LongTaskOutputs {
  readonly artifacts: readonly LongTaskViewArtifact[];
  readonly links: readonly LongTaskViewLink[] | undefined;
}

export function longTaskArtifactsOf(
  row: ShellLongTaskRow,
  extra: readonly LongTaskArtifact[] = [],
): readonly LongTaskViewArtifact[] {
  const seen = new Set<string>();
  const out: LongTaskViewArtifact[] = [];
  for (const item of [...(row.artifacts ?? []), ...extra]) {
    const text = item.text.trim();
    if (text === '') continue;
    const href = item.href === undefined ? undefined : longTaskUrlOf(item.href) ?? undefined;
    const sha = item.sha === undefined || item.sha.trim() === '' ? undefined : item.sha.trim();
    const key = href ?? sha ?? text;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ text, href, sha, meta: item.meta, key });
  }
  return out.slice(0, LONG_TASK_ARTIFACT_MAX);
}

export function longTaskOutputsOf(
  row: ShellLongTaskRow,
  extraArtifacts: readonly LongTaskArtifact[] = [],
  extraLinks: readonly LongTaskViewLink[] = [],
): LongTaskOutputs {
  const artifacts = longTaskArtifactsOf(row, extraArtifacts);
  const taken = new Set(artifacts.map((one) => one.href).filter((one) => one !== undefined));
  const links = longTaskLinksOf(row, extraLinks)?.filter((link) => !taken.has(link.href));
  return { artifacts, links };
}
