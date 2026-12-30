import type { ActivityKind, LandingKind, MarketActionVerb } from '@dsh-workbench/shared/contract/protocol/market-activity';
import {
  provisionActionSpecOf,
  provisionJournalTargetOf,
  provisionTargetOf,
} from '@dsh-workbench/shared/host-internal/supply';
import type { ProvisionAction } from '@dsh-workbench/shared/host-internal/base';
import type { ProvisionActionSpec } from '@dsh-workbench/shared/host-internal/supply';
import type { BundleInstallOptions, MarketService, SupplyInstallOptions } from '../market-transaction/market-types';

interface MarketWriteContext {
  readonly requestId?: string | undefined;
  readonly label?: string | undefined;
  readonly origin?: string | undefined;
}

export interface MarketWriteIntent extends MarketWriteContext {
  readonly action: ProvisionAction;
  readonly target: string;
  readonly verb: MarketActionVerb;
  readonly kind: ActivityKind;
  readonly landing: LandingKind;
}

interface MarketWriteIdentifiers {
  readonly id?: string | undefined;
  readonly unit?: string | undefined;
  readonly spec?: string | undefined;
  readonly name?: string | undefined;
}

export interface MarketWriteIntentInput
  extends Omit<MarketWriteIntent, 'verb' | 'kind' | 'landing' | 'target'>,
    MarketWriteIdentifiers {
  readonly verb?: MarketActionVerb | undefined;
}

export type MarketWriteSupplyOptions = SupplyInstallOptions & { readonly intent: MarketWriteIntent };
export type MarketWriteBundleOptions = BundleInstallOptions & { readonly intent: MarketWriteIntent };

type WriteOptions<Shape> = Shape & { readonly intent: MarketWriteIntent };

type HasOptions<Param> = unknown extends Param
  ? false
  : [NonNullable<Param>] extends [object]
    ? true
    : false;

type WriterMethod<Method> = Method extends (first: infer First, last: infer Last) => infer Result
  ? HasOptions<Last> extends true
    ? (first: First, options: WriteOptions<NonNullable<Last>>) => Result
    : Method
  : Method extends (only: infer Only) => infer Result
    ? HasOptions<Only> extends true
      ? (options: WriteOptions<NonNullable<Only>>) => Result
      : Method
    : Method;

export type MarketWriter = { readonly [Method in keyof MarketService]: WriterMethod<MarketService[Method]> };

function specOf(action: ProvisionAction): ProvisionActionSpec {
  const spec = provisionActionSpecOf(action);
  if (spec === undefined) throw new Error(`市场写入动作没有元数据：${action}`);
  return spec;
}

export function marketWriteIntentOf(input: MarketWriteIntentInput): MarketWriteIntent {
  const spec = specOf(input.action);
  const verb = input.verb ?? spec.meta.verb;
  const kind = spec.kindByVerb?.[verb] ?? spec.meta.kind;
  return {
    action: input.action,
    target: provisionJournalTargetOf(input.action, input),
    verb,
    kind,
    landing: spec.meta.landing,
    ...(input.requestId === undefined ? {} : { requestId: input.requestId }),
    ...(input.label === undefined ? {} : { label: input.label }),
    ...(input.origin === undefined ? {} : { origin: input.origin }),
  };
}

export function marketWriteIntentFor(action: ProvisionAction, value = ''): MarketWriteIntent {
  return marketWriteIntentOf({ action, [provisionTargetOf(action)]: value } as MarketWriteIntentInput);
}
