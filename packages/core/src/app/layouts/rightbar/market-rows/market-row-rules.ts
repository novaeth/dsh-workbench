import type { MarketNote, ModuleUpdate } from './market-row-types';
import { moduleUpdateOf } from './market-row-finalize';

export interface MarketRowFacts {
  readonly installed: string | undefined;
  readonly latest: string | undefined;
  readonly declared: string | undefined;
  readonly drifted: boolean;
  readonly blocked?: ModuleUpdate['blocked'] | undefined;
  readonly pkg?: string | undefined;
  readonly updatePkg?: string | undefined;
  readonly market?: ModuleUpdate['market'] | undefined;
  readonly versions?: ModuleUpdate['versions'] | undefined;
  readonly spec?: string | undefined;
  readonly registry?: string | undefined;
  readonly local: boolean;
  readonly updateOffered: boolean;
  readonly askAgent: boolean;
}

export interface MarketRowDrift {
  readonly note: MarketNote;
  readonly stateKey: 'panels.market.pluginVersionMismatch';
  readonly level: 'attention';
  readonly reinstall?: string | undefined;
}

export interface MarketRowRules {
  readonly drifted: boolean;
  readonly drift?: MarketRowDrift | undefined;
  readonly moduleUpdate?: ModuleUpdate | undefined;
  readonly canUpdate: boolean;
}

function driftOf(facts: MarketRowFacts): MarketRowDrift | undefined {
  if (!facts.drifted || facts.declared === undefined) return undefined;
  return {
    note: {
      key: 'panels.market.configDriftedNote',
      params: { declared: facts.declared, installed: facts.installed ?? '' },
      tone: 'alert',
    },
    stateKey: 'panels.market.pluginVersionMismatch',
    level: 'attention',
    ...(facts.pkg === undefined ? {} : { reinstall: `${facts.pkg}@${facts.declared}` }),
  };
}

export function rowRulesOf(facts: MarketRowFacts): MarketRowRules {
  const { installed, latest, blocked, market, versions, updatePkg, spec, registry } = facts;
  const moduleUpdate = moduleUpdateOf({
    installed,
    latest,
    blocked,
    market,
    versions,
    pkg: updatePkg,
    spec,
    registry,
  });
  const drift = driftOf(facts);
  return {
    drifted: drift !== undefined,
    ...(drift === undefined ? {} : { drift }),
    ...(moduleUpdate === undefined ? {} : { moduleUpdate }),
    canUpdate:
      facts.updateOffered &&
      moduleUpdate === undefined &&
      drift?.reinstall === undefined &&
      !facts.askAgent,
  };
}