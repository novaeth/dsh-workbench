import { Fragment, createElement as h, type ReactNode } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import { Spinner } from '@dsh-workbench/shared';
import { StateDot } from '@deepseek-ai/dsh-client-ui-primitives';
import type { MarketRow } from '../market-rows/market-row-types';
import type { MarketProgress, TerminalState } from '../market-rows/market-display';
import { MARKET_STATE_KEY, marketDotOf } from '../market-rows/market-rows';
import { problemCardCarriesNote } from '../failure/market-problem-card';
import { terminalTextOf } from '../market-state/market-terminal';
import styles from '../../market/MarketPage.module.css';

function Reason({ children }: { readonly children: ReactNode }) {
  return (
    <>
      <span className={styles.marketSep} aria-hidden="true">·</span>
      <span className={styles.marketReason}>{children}</span>
    </>
  );
}

export function MarketLineStatus({
  t,
  row,
  quiet,
  running = false,
  terminal,
  progress,
  snapshotLoading,
}: {
  readonly t: Translate;
  readonly row: MarketRow;
  readonly quiet: boolean;
  readonly running?: boolean | undefined;
  readonly terminal?: TerminalState | undefined;
  readonly progress?: MarketProgress | undefined;
  readonly snapshotLoading?: boolean | undefined;
}) {
  const busy =
    progress !== undefined &&
      progress.kind !== 'checking' &&
      progress.phase !== 'interrupted' &&
      terminal === undefined;
  const holdRemoved =
    snapshotLoading === true && (row.state === 'missing' || row.stateKey === 'panels.market.removed');
  if (quiet || busy || holdRemoved) return null;
  if (running && row.workbench !== true) return null;
  const stateText = t(row.stateKey ?? MARKET_STATE_KEY[row.state]);
  const terminalText = terminalTextOf(stateText, terminal, t);
  const hiddenNote = problemCardCarriesNote(row.problem);
  const noteText =
    row.note === undefined || hiddenNote || row.note.detailOnly === true
      ? null
      : t(row.note.key, row.note.params);
  if (running && noteText === null) return null;
  return (
    <span className={styles.marketStatus} data-terminal={terminal}>
      {running ? null : (
        <>
          {row.state === 'checking' ? (
            <Spinner size={14} />
          ) : (
            <StateDot state={marketDotOf(row)} size={9} />
          )}
          <span className={styles.marketStateText}>{stateText}</span>
          {terminalText === undefined ? null : <Reason>{terminalText}</Reason>}
          {row.noticeKey === undefined ? null : <Reason>{t(row.noticeKey, row.noticeParams)}</Reason>}
          {row.rowHint === undefined ? null : (
            <Reason>{t(row.rowHint.key, row.rowHint.params)}</Reason>
          )}
          {row.hint === undefined || row.hint.detailOnly === true ? null : (
            <Reason>{t(row.hint.key, row.hint.params)}</Reason>
          )}
        </>
      )}
      {noteText === null ? null : <Reason>{noteText}</Reason>}
    </span>
  );
}
