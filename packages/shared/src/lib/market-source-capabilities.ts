import type {
  MarketSourceConfig,
  MarketSourceKind,
  MarketSourcePolicy,
} from '../contract/protocol/market-index.js';

export type MarketSourceDisplayState = 'writable' | 'read-only';
export type MarketSourcePolicyAction = 'enable' | 'disable';

export interface MarketSourceCapabilities {
  readonly kind: MarketSourceKind;
  readonly policy: MarketSourcePolicy;
  readonly writable: boolean | null;
  readonly publishable: boolean;
  readonly display: MarketSourceDisplayState;
  readonly approval: MarketSourceDisplayState;
  readonly policyActions: readonly MarketSourcePolicyAction[];
}

export function sourceCapabilitiesOf(
  source: Pick<MarketSourceConfig, 'kind' | 'policy'>,
): MarketSourceCapabilities {
  const policy: MarketSourcePolicy = source.policy ?? 'catalog-only';
  const publishable = source.kind === 'git' && policy === 'artifacts-in-repo';
  const policyActions: readonly MarketSourcePolicyAction[] =
    source.kind === 'git' ? (policy === 'artifacts-in-repo' ? ['disable'] : ['enable']) : [];
  return {
    kind: source.kind,
    policy,
    writable: source.kind === 'http' ? false : null,
    publishable,
    display: publishable ? 'writable' : 'read-only',
    approval: policy === 'artifacts-in-repo' ? 'writable' : 'read-only',
    policyActions,
  };
}
