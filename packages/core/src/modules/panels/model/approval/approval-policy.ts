import { marketSourceOf } from '@dsh-workbench/shared/host-internal/supply';
import type { ApprovalPolicy } from '@dsh-workbench/shared/host-internal/unit';
import type { MarketSourcesStore } from '@/shared/api/host/market/market-sources-store';
import type { MarketSourceLookup, PanelsToolApprovalDeps } from './approval';
import { compilePanelsApprovalPolicy } from '../tools/tool-descriptor';
import { panelsToolDescriptorsOf } from '../tools/panels-tool-descriptors';

export interface PanelsApprovalInput extends Omit<PanelsToolApprovalDeps, 'marketSource'> {
  readonly marketSources?: MarketSourcesStore | undefined;
}

export type { PanelApprovalProbes } from '../tools/tool-descriptor';

export function panelsApprovalFor(input: PanelsApprovalInput = {}): ApprovalPolicy {
  const { marketSources, ...rest } = input;
  const marketSource: MarketSourceLookup | undefined =
    marketSources === undefined ? undefined : (id) => marketSourceOf(marketSources.read(), id);
  return compilePanelsApprovalPolicy(panelsToolDescriptorsOf(), {
    ...rest,
    ...(marketSource === undefined ? {} : { marketSource }),
  });
}