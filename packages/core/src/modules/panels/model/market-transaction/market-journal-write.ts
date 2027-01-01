import { messageOf } from '@dsh-workbench/shared/host-internal/guards';
import { randomUUID } from 'node:crypto';
import { targetBodyOfKind } from '@dsh-workbench/shared/host-internal/supply';
import { progressCategoryOf } from '@dsh-workbench/shared/host-internal/text';
import { WorkbenchDataError } from '@dsh-workbench/shared/host-internal/data';
import { now } from '@dsh-workbench/shared/host-internal/runtime';
import type { ProgressReport, ProgressStep } from '@dsh-workbench/shared/contract/protocol/market-activity';
import { isWorkbenchTarget } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { ActionProgressReport, MarketService } from './market-types';
import type { MarketWriteBundleOptions, MarketWriteSupplyOptions, MarketWriter } from '../market-write/intent';
import { MARKET_WRITE_BINDINGS, type MarketWriteBinding, type MarketWriteMethod } from '../market-write/actions';
import { restartKindOf, type MarketWriteFace } from '@/shared/api/host/market/market-journal';
import { landsImmediately } from './market-landing';
import { marketWriteSettlementOf } from './market-journal-facts';

interface FailureFacts {
  readonly command: string;
  readonly exitCode: number | null;
  readonly output: string;
}

function failureFactsIn(value: unknown): FailureFacts | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const row = value as Record<string, unknown>;
  const { command, exitCode, output } = row;
  if (typeof command !== 'string' || typeof output !== 'string') return undefined;
  if (exitCode !== null && typeof exitCode !== 'number') return undefined;
  return { command, exitCode, output };
}


export function progressReportOf(
  step: ProgressStep,
  source: string,
  site: string | undefined,
  at: number,
): ProgressReport {
  return {
    ...step,
    kind: 'steps',
    category: progressCategoryOf(step, 'prepare'),
    source: step.source ?? source,
    ...(site === undefined ? {} : { site }),
    at,
  };
}
interface JournalContext {
  readonly method: string;
  readonly fallbackPkg?: string | undefined;
  readonly selfUpdate?: boolean | undefined;
}

async function journaled<T, O extends MarketWriteSupplyOptions | MarketWriteBundleOptions>(
  journal: MarketWriteFace,
  options: O,
  run: (options: O) => Promise<T>,
  context: JournalContext,
): Promise<T> {
  const intent = options.intent;
  const requestId = intent.requestId ?? randomUUID();
  const startedAt = Date.now();
  const report: ActionProgressReport = (progress) => {
    const site = new Error().stack?.split('\n').slice(2, 5).join(' | ');
    journal.activityProgress(requestId, progressReportOf(progress, context.method, site, now()));
  };
  const callOptions = { ...options, report } as O;
  let journalTarget = intent.target;
  journal.begin({
    requestId,
    target: journalTarget,
    kind: intent.kind,
    landing: intent.landing,
    startedAt,
    ...(intent.verb === undefined ? {} : { verb: intent.verb }),
    ...(intent.origin === undefined ? {} : { origin: intent.origin }),
    ...(intent.label === undefined ? {} : { label: intent.label }),
  });
  try {
    const result = await run(callOptions);
    const settlement = marketWriteSettlementOf(result, context.fallbackPkg);
    const change = settlement.application;
    const unit = settlement.unit;
    if (targetBodyOfKind(journalTarget, 'spec') !== undefined && unit !== undefined && unit !== '') {
      journalTarget = `unit:${unit}`;
      journal.rekey(requestId, journalTarget);
    } else if (targetBodyOfKind(journalTarget, 'spec') !== undefined && settlement.pluginPkg !== undefined) {
      journalTarget = `plugin:${settlement.pluginPkg}`;
      journal.rekey(requestId, journalTarget, intent.kind === 'removing' ? 'removal' : 'plugin');
    }
    const failure = change.errorDetail ?? change.errorCode ?? change.application;
    if (change.application === 'cancelled') {
      journal.cancelActivity(requestId);
      return result;
    }
    if (change.application === 'overridden') {
      journal.overriddenActivity(requestId);
      return result;
    }
    if (change.application === 'failed') {
      journal.failActivity(requestId, {
        code: 'write-failed',
        detail: failure,
        ...(change.command === undefined ? {} : { command: change.command }),
        ...(change.exitCode === undefined ? {} : { exitCode: change.exitCode }),
        ...(change.output === undefined ? {} : { output: change.output }),
      });
      return result;
    }
    if (targetBodyOfKind(journalTarget, 'spec') !== undefined) {
      journal.landed(requestId);
      return result;
    }
    const { version, beforeVersion } = settlement.versions;
    const restart = (): void => {
      if (isWorkbenchTarget(journalTarget) || intent.kind === 'removing') return;
      journal.restartRequired({
        target: journalTarget,
        kind: restartKindOf(journalTarget),
        requestId,
        reason: version === undefined && beforeVersion === undefined ? 'unknown' : 'applied',
        ...(version === undefined ? {} : { version }),
        ...(beforeVersion === undefined ? {} : { beforeVersion }),
      });
    };
    if (landsImmediately(intent.landing)) {
      journal.landed(requestId);
      if (change.application === 'restart-required') restart();
      return result;
    }
    if (change.application === 'restart-required' && !isWorkbenchTarget(journalTarget)) {
      journal.landed(requestId);
      restart();
      return result;
    }
    journal.landing(
      requestId,
      version,
      beforeVersion,
      context.selfUpdate === true ? startedAt : undefined,
    );
    return result;
  } catch (error) {
    const facts = error instanceof WorkbenchDataError ? failureFactsIn(error.failure) : undefined;
    const output = (error instanceof WorkbenchDataError ? error.detail : undefined) ?? facts?.output;
    journal.failActivity(requestId, {
      code: 'write-failed',
      detail: messageOf(error),
      ...(facts === undefined ? {} : { command: facts.command, exitCode: facts.exitCode }),
      ...(output === undefined ? {} : { output }),
    });
    throw error;
  }
}

type MethodCall = (...args: unknown[]) => Promise<unknown>;

function serviceCallOf(market: MarketService, method: MarketWriteMethod): MethodCall {
  return (...args) => (market[method] as unknown as MethodCall)(...args);
}

function journaledMethod(binding: MarketWriteBinding, market: MarketService, journal: MarketWriteFace) {
  const call = serviceCallOf(market, binding.method);
  const method = binding.method;
  const journalBinding = binding.journal;
  if (journalBinding.form === 'none') {
    return (id: string) => call(id);
  }
  if (journalBinding.form === 'options') {
    return (options: MarketWriteSupplyOptions) =>
      journaled(journal, options, (next) => call(next), { method });
  }
  const context = journalBinding.context;
  return (id: string, options: MarketWriteSupplyOptions | MarketWriteBundleOptions) =>
    journaled(journal, options, (next) => call(id, next), {
      method,
      ...(context === 'selfUpdate' ? { selfUpdate: true } : {}),
      ...(context === 'fallbackPkg' ? { fallbackPkg: id } : {}),
    });
}

export function withMarketJournal(market: MarketService, journal: MarketWriteFace): MarketWriter {
  const writer: Record<string, unknown> = { list: () => market.list() };
  for (const binding of Object.values(MARKET_WRITE_BINDINGS)) {
    writer[binding.method] = journaledMethod(binding, market, journal);
  }
  return writer as unknown as MarketWriter;
}
