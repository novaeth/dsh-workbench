import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MARKET_FACT, MARKET_JOURNAL_FACT } from '@dsh-workbench/shared/contract/facts';
import { MARKET_JOURNAL_SERVICE } from '@dsh-workbench/shared/host-internal/base';
import { wireMarketJournal } from '../market-transaction/market-journal-wire';

let home = '';

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'wb-journal-wire-'));
  process.env.DSH_WORKBENCH_HOME = home;
});

afterEach(async () => {
  await new Promise((resolve) => setTimeout(resolve, 20));
  delete process.env.DSH_WORKBENCH_HOME;
  rmSync(home, { recursive: true, force: true });
});

describe('市场 journal 接线', () => {
  it('把 journal 提供成服务并订上事实', () => {
    const provided: { name: string; value: unknown }[] = [];
    const effects: string[] = [];
    const journal = wireMarketJournal({
      ctx: {
        provide: (name: string, value: unknown) => provided.push({ name, value }),
        effect: (run: () => () => void, label: string) => {
          effects.push(label);
          run();
        },
      } as never,
      bumpFacts: () => undefined,
    });

    expect(provided).toEqual([{ name: MARKET_JOURNAL_SERVICE, value: journal }]);
    expect(effects).toHaveLength(1);
  });

  it('进度只失效台账，结构变化同时失效快照与台账', () => {
    const facts: string[][] = [];
    const journal = wireMarketJournal({
      ctx: {
        provide: () => undefined,
        effect: (run: () => () => void) => {
          run();
        },
      } as never,
      bumpFacts: (names) => facts.push([...names]),
    });
    void journal.reads.track(
      { purpose: 'global', scope: { mode: 'all' } },
      (report) => {
        report({ kind: 'targets', done: 1, total: 2, at: 1 });
        return new Promise<never>(() => undefined);
      },
    );

    expect(facts).toContainEqual([MARKET_FACT, MARKET_JOURNAL_FACT]);
    expect(facts).toContainEqual([MARKET_JOURNAL_FACT]);
  });

  it('没有 effect 与 bumpFacts 时也能接起来', () => {
    const provided: string[] = [];
    wireMarketJournal({
      ctx: { provide: (name: string) => provided.push(name) } as never,
    });

    expect(provided).toEqual([MARKET_JOURNAL_SERVICE]);
  });
});
