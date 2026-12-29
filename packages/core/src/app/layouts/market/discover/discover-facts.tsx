import { createElement as h } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import type { SourceFactRow } from './discover-view';
import { FactRows } from '../fact-rows';

export function DiscoverFacts({
  t,
  rows,
  author,
}: {
  readonly t: Translate;
  readonly rows: readonly SourceFactRow[];
  readonly author?: string | undefined;
}) {
  return (
    <FactRows
      t={t}
      author={author}
      rows={rows.map((row) => ({ labelKey: row.labelKey, value: row.value, code: true }))}
    />
  );
}
