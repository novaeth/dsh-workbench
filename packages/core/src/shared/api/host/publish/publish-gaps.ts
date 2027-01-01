import { join } from 'node:path';
import type { PublishAcceptance, PublishChangelog } from '@dsh-workbench/shared/contract/protocol/market-index';
import {
  CHANGELOG_FILE,
  CHANGELOG_KINDS,
  changelogDate,
  changelogHasEntry,
  changelogSectionOf,
  planChangelog,
  type ChangelogKind,
} from '@dsh-workbench/shared/host-internal/runtime';
import { acceptanceOfDesign } from '@dsh-workbench/shared/host-internal/supply';

export type PublishAcceptanceState = 'missing' | 'empty' | 'incomplete';

export type PublishGap =
  | { readonly kind: 'gate' }
  | { readonly kind: 'category' }
  | { readonly kind: 'changelog'; readonly version: string }
  | {
      readonly kind: 'acceptance';
      readonly state: PublishAcceptanceState;
      readonly checked: number;
      readonly total: number;
    };

export interface PublishGapFacts {
  readonly target: string;
  readonly gatesOn: boolean;
  readonly category?: string | undefined;
  readonly changelog?: PublishChangelog | undefined;
  readonly acceptance?: PublishAcceptance | undefined;
}

export function publishGapsOf(facts: PublishGapFacts): readonly PublishGap[] {
  const gaps: PublishGap[] = [];
  if (facts.gatesOn) gaps.push({ kind: 'gate' });
  if (facts.target === 'market' && (facts.category ?? '') === '') gaps.push({ kind: 'category' });
  if (facts.changelog?.missing === true) gaps.push({ kind: 'changelog', version: facts.changelog.version });
  const acceptance = facts.acceptance;
  if (acceptance === undefined) {
    gaps.push({ kind: 'acceptance', state: 'missing', checked: 0, total: 0 });
  } else if (acceptance.total === 0) {
    gaps.push({ kind: 'acceptance', state: 'empty', checked: acceptance.checked, total: acceptance.total });
  } else if (acceptance.checked < acceptance.total) {
    gaps.push({
      kind: 'acceptance',
      state: 'incomplete',
      checked: acceptance.checked,
      total: acceptance.total,
    });
  }
  return gaps;
}

export function acceptanceOf(dir: string, designOf: (dir: string) => unknown): PublishAcceptance | undefined {
  const design = designOf(dir);
  if (typeof design !== 'object' || design === null) return undefined;
  return acceptanceOfDesign(design);
}

function kindOf(given: string | undefined): ChangelogKind {
  const wanted = (given ?? '').trim();
  return (CHANGELOG_KINDS as readonly string[]).includes(wanted) ? (wanted as ChangelogKind) : 'changed';
}

export function changelogOf(
  dir: string,
  version: string,
  note: string,
  given: string | undefined,
  readFile: (file: string) => string | undefined,
): PublishChangelog {
  const text = readFile(join(dir, CHANGELOG_FILE));
  if (note !== '') {
    const plan = planChangelog(text ?? '', { version, kind: kindOf(given), note, date: changelogDate() });
    if (plan !== undefined) {
      return {
        version: plan.version,
        text: plan.section,
        ...(plan.action === 'written' ? { pending: true } : {}),
      };
    }
  }
  if (text === undefined || !changelogHasEntry(text, version)) return { version, missing: true };
  return { version, text: changelogSectionOf(text, version) ?? '' };
}
