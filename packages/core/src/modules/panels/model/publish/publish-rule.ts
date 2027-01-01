export const SOURCE_MARKET_ONLY_TEXT = 'source 只用于模块市场：其他出口不接受 source，不能静默写索引。';

export interface PublishSourceRule {
  readonly target: string;
  readonly source: string;
  readonly refresh: boolean;
  readonly verify?: boolean | undefined;
}

export function sourceDeniedOf(rule: PublishSourceRule): string | undefined {
  if (rule.source === '') return undefined;
  if (rule.verify === true || rule.refresh) return undefined;
  if (rule.target === '' || rule.target === 'market' || rule.target === 'local') return undefined;
  return SOURCE_MARKET_ONLY_TEXT;
}
