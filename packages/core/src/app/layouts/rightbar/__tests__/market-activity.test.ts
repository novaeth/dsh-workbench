import { describe, expect, it } from 'vitest';
import type { JournalEvent, MarketViewSnapshot } from '../market-activity';
import type { MarketRow } from '../market-row-types';
import { emptyMarketSnapshot, reduceMarketSnapshot } from '../market-activity';
import type { ClientFacts } from '../market-display';
import { buildMarketDisplay } from '../market-display';
import { displayOfPending } from './display-fixture';

const client = (sessionStartedAt: number, rowTargets?: ReadonlySet<string>): ClientFacts => ({
  ...(rowTargets === undefined ? {} : { rowTargets }),
  clientSessionStartedAt: sessionStartedAt,
  section: {
    defaults: new Set<string>(),
    held: new Set<string>(),
    updates: {},
    listed: new Set<string>(),
    installable: new Set<string>(),
    settling: false,
    freshness: 'fresh',
    installedRead: 'ok',
    readStale: false,
    marketProblem: null,
    modulesCheck: 'ok',
    pluginsCheck: 'ok',
    names: new Map(),
    titleOf: (title: { readonly unit?: string } | undefined) => title?.unit ?? '',
    toldAt: null,
    t: (() => '') as never,
  },
});

const run = (events: JournalEvent[]): MarketViewSnapshot => {
  const snapshot = events.reduce(reduceMarketSnapshot, emptyMarketSnapshot());
  return {
    ...snapshot,
    clientReport: { roster: [], refusals: [] },
  };
};

const writeStart = (at: number): JournalEvent => ({
  type: 'write-start',
  requestId: 'r1',
  target: 'unit:a',
  kind: 'installing',
  landing: 'roster',
  at,
});

describe('market activity slice', () => {
  it('shows progress while a landing read is still not landed', () => {
    const events: JournalEvent[] = [
      writeStart(0),
      { type: 'write-applied', requestId: 'r1', at: 10 },
      { type: 'read-start', readId: 'read1', purpose: 'landing', scope: { mode: 'targets', targets: ['unit:a'] }, at: 20, requestId: 'r1' },
      { type: 'read-completed', readId: 'read1', outcome: 'not-landed', at: 30 },
    ];
    const display = buildMarketDisplay(run(events), client(0));
    expect(display.progress.get('unit:a')?.phase).toBe('awaiting-landing');
    expect(display.terminal.has('unit:a')).toBe(false);
  });

  it('moves to succeeded only when the landing read lands', () => {
    const events: JournalEvent[] = [
      writeStart(0),
      { type: 'write-applied', requestId: 'r1', at: 10 },
      { type: 'read-start', readId: 'read1', purpose: 'landing', scope: { mode: 'targets', targets: ['unit:a'] }, at: 20, requestId: 'r1' },
      { type: 'read-completed', readId: 'read1', outcome: 'landed', at: 30 },
    ];
    const display = buildMarketDisplay(run(events), client(0));
    expect(display.progress.has('unit:a')).toBe(false);
    expect(display.terminal.get('unit:a')).toBe('succeeded');
  });

  it('keeps agent-initiated writes on the same path', () => {
    const event = { ...writeStart(0), agent: true } as JournalEvent;
    const display = buildMarketDisplay(run([event]), client(0));
    expect(display.progress.get('unit:a')?.phase).toBe('working');
  });

  it('does not use an old completed read as a conclusion after F5', () => {
    const events: JournalEvent[] = [
      { type: 'read-start', readId: 'read1', purpose: 'global', scope: { mode: 'all' }, at: 10 },
      { type: 'read-completed', readId: 'read1', outcome: 'concluded', at: 20 },
    ];
    const display = buildMarketDisplay(run(events), client(100));
    expect(display.readRequest).toEqual({ reason: 'f5', scope: { mode: 'all' } });
  });

  it('exposes restart-required as a terminal state', () => {
    const events: JournalEvent[] = [
      writeStart(0),
      { type: 'write-applied', requestId: 'r1', at: 10 },
      { type: 'restart-required', requestId: 'r1', target: 'unit:a', kind: 'module', version: '1.0.0', at: 20 },
    ];
    const display = buildMarketDisplay(run(events), client(0));
    expect(display.terminal.get('unit:a')).toBe('restart-required');
  });

  it('turns host restart into interrupted progress, not failed', () => {
    const events: JournalEvent[] = [writeStart(0), { type: 'host-restart', at: 10 }];
    const display = buildMarketDisplay(run(events), client(0));
    expect(display.progress.get('unit:a')?.phase).toBe('interrupted');
    expect(display.terminal.has('unit:a')).toBe(false);
  });

  it('does not let an old failed activity suppress a newer working one', () => {
    const events: JournalEvent[] = [
      writeStart(0),
      { type: 'write-applied', requestId: 'r1', at: 10 },
      { type: 'read-start', readId: 'read1', purpose: 'landing', scope: { mode: 'targets', targets: ['unit:a'] }, at: 20, requestId: 'r1' },
      { type: 'read-failed', readId: 'read1', reason: 'timeout', at: 30 },
      { type: 'write-start', requestId: 'r2', target: 'unit:a', kind: 'installing', landing: 'roster', at: 40 },
    ];
    const display = buildMarketDisplay(run(events), client(0));
    expect(display.progress.get('unit:a')?.requestId).toBe('r2');
    expect(display.terminal.has('unit:a')).toBe(false);
  });

  it('lets failed win over restart-required', () => {
    const events: JournalEvent[] = [
      writeStart(0),
      { type: 'write-applied', requestId: 'r1', at: 10 },
      { type: 'read-start', readId: 'read1', purpose: 'landing', scope: { mode: 'targets', targets: ['unit:a'] }, at: 20, requestId: 'r1' },
      { type: 'read-failed', readId: 'read1', reason: 'timeout', at: 30 },
      { type: 'restart-required', requestId: 'r1', target: 'unit:a', kind: 'module', at: 40 },
    ];
    const display = buildMarketDisplay(run(events), client(0));
    expect(display.terminal.get('unit:a')).toBe('failed');
  });

  it('moves a pending restart marker to confirming on host restart', () => {
    const events: JournalEvent[] = [
      writeStart(0),
      { type: 'write-applied', requestId: 'r1', at: 10 },
      { type: 'restart-required', requestId: 'r1', target: 'unit:a', kind: 'module', at: 20 },
      { type: 'host-restart', at: 30 },
    ];
    const display = buildMarketDisplay(run(events), client(0));
    expect(display.progress.get('unit:a')?.phase).toBe('confirming');
    expect(display.terminal.has('unit:a')).toBe(false);
  });

  it('shows checking for a running target read and unknown for unchecked without old conclusion', () => {
    const events: JournalEvent[] = [
      { type: 'read-start', readId: 'read1', purpose: 'global', scope: { mode: 'targets', targets: ['unit:a'] }, at: 10 },
    ];
    const display = buildMarketDisplay(run(events), client(0));
    expect(display.progress.get('unit:a')?.kind).toBe('checking');
    expect(display.terminal.has('unit:a')).toBe(false);
  });

  it('keeps a trusted old conclusion on unchecked', () => {
    const events: JournalEvent[] = [
      { type: 'read-start', readId: 'read1', purpose: 'global', scope: { mode: 'targets', targets: ['unit:a'] }, at: 10 },
      { type: 'read-completed', readId: 'read1', outcome: 'unchecked', at: 20 },
    ];
    const facts = { ...client(0), lastConclusions: new Set(['unit:a']) };
    const display = buildMarketDisplay(run(events), facts);
    expect(display.terminal.has('unit:a')).toBe(false);
  });

  it('closes an interrupted activity only through a bound verification read', () => {
    const events: JournalEvent[] = [
      writeStart(0),
      { type: 'host-restart', at: 10 },
      { type: 'read-start', readId: 'read1', purpose: 'verification', scope: { mode: 'targets', targets: ['unit:a'] }, at: 20, requestId: 'r1' },
      { type: 'read-completed', readId: 'read1', outcome: 'confirmed', at: 30 },
    ];
    const display = buildMarketDisplay(run(events), client(0));
    expect(display.progress.has('unit:a')).toBe(false);
    expect(display.terminal.get('unit:a')).toBe('succeeded');
  });

  it('treats verification not-installed as failed for install, removed for removal', () => {
    const install: JournalEvent[] = [
      writeStart(0),
      { type: 'host-restart', at: 10 },
      { type: 'read-start', readId: 'read1', purpose: 'verification', scope: { mode: 'targets', targets: ['unit:a'] }, at: 20, requestId: 'r1' },
      { type: 'read-completed', readId: 'read1', outcome: 'not-installed', at: 30 },
    ];
    expect(buildMarketDisplay(run(install), client(0)).terminal.get('unit:a')).toBe('failed');

    const removal: JournalEvent[] = [
      { type: 'write-start', requestId: 'r1', target: 'unit:a', kind: 'removing', landing: 'removal', at: 0 },
      { type: 'host-restart', at: 10 },
      { type: 'read-start', readId: 'read1', purpose: 'verification', scope: { mode: 'targets', targets: ['unit:a'] }, at: 20, requestId: 'r1' },
      { type: 'read-completed', readId: 'read1', outcome: 'not-installed', at: 30 },
    ];
    expect(buildMarketDisplay(run(removal), client(0)).terminal.get('unit:a')).toBe('removed');
  });

  it('expands a scope=all read to the current row targets', () => {
    const events: JournalEvent[] = [
      { type: 'read-start', readId: 'read1', purpose: 'global', scope: { mode: 'all' }, at: 10 },
    ];
    const display = buildMarketDisplay(run(events), client(0, new Set(['unit:a'])));
    expect(display.progress.get('unit:a')?.kind).toBe('checking');
  });

  it('maps a scope=all unchecked read without old conclusion to unknown', () => {
    const events: JournalEvent[] = [
      { type: 'read-start', readId: 'read1', purpose: 'global', scope: { mode: 'all' }, at: 10 },
      { type: 'read-completed', readId: 'read1', outcome: 'unchecked', at: 20 },
    ];
    const display = buildMarketDisplay(run(events), client(0, new Set(['unit:a'])));
    expect(display.terminal.get('unit:a')).toBe('unknown');
  });

  it('maps a scope=all failed read to probe-timeout', () => {
    const events: JournalEvent[] = [
      { type: 'read-start', readId: 'read1', purpose: 'global', scope: { mode: 'all' }, at: 10 },
      { type: 'read-failed', readId: 'read1', reason: 'timeout', at: 20 },
    ];
    const display = buildMarketDisplay(run(events), client(0, new Set(['unit:a'])));
    expect(display.terminal.get('unit:a')).toBe('probe-timeout');
  });

  it('overlays progress onto a real MarketRow and puts it in the in-progress section', () => {
    const row = {
      id: 'a',
      titleKey: 'unit.a',
      state: 'unchecked',
      canInstall: false,
      canUpdate: false,
      canUninstall: false,
    } as MarketRow;
    const display = buildMarketDisplay(run([writeStart(0)]), client(0), [row]);
    expect(display.marketRows).toEqual([row]);
    expect(display.inProgress).toEqual([row]);
    expect(display.sections.find((section) => section.id === 'in-progress')?.rows).toEqual([row]);
  });

  it('feeds a real MarketBody consumer from displayOfPending', () => {
    const row = {
      id: 'a',
      titleKey: 'unit.a',
      state: 'unchecked',
      canInstall: false,
      canUpdate: false,
      canUninstall: false,
    } as MarketRow;
    const pending = { id: 'a', action: 'install', since: 0 } as const;
    const working = displayOfPending([row], pending, false);
    expect(working.marketRows).toEqual([row]);
    expect(working.inProgress).toEqual([row]);
    expect(working.sections.find((section) => section.id === 'in-progress')?.rows).toEqual([row]);

    const done = displayOfPending([row], pending, true);
    expect(done.inProgress).toEqual([]);
    expect(done.sections.some((section) => section.id === 'in-progress')).toBe(false);
  });

  it('turns a real landing read failure into failed', () => {
    const events: JournalEvent[] = [
      writeStart(0),
      { type: 'write-applied', requestId: 'r1', at: 10 },
      { type: 'read-start', readId: 'read1', purpose: 'landing', scope: { mode: 'targets', targets: ['unit:a'] }, at: 20, requestId: 'r1' },
      { type: 'read-failed', readId: 'read1', reason: 'timeout', at: 30 },
    ];
    const display = buildMarketDisplay(run(events), client(0));
    expect(display.terminal.get('unit:a')).toBe('failed');
  });
});
