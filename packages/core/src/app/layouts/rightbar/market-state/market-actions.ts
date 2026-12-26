import { confirmActionsOf } from './market-action-spec';

export const CONFIRM_ACTIONS = confirmActionsOf();

export {
  MARKET_ACTION_SPECS,
  MARKET_PROGRESS_KEY,
  actionLabelKey,
  actionOfActivity,
  actionSpecOf,
  assumedAppliedOf,
  awaitsReadBackOf,
  confirmActionsOf,
  depsOnlyInstall,
  progressKeyOf,
  steadyOf,
  toastKeyOf,
  updateVerdictApplies,
  verbOf,
  verbOfAction,
} from './market-action-spec';
export type {
  MarketActionActivityRule,
  MarketActionCopy,
  MarketActionReadBack,
  MarketActionSpec,
  MarketActionTargetKind,
} from './market-action-spec';
