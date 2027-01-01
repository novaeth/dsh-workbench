import {
  BUNDLE_INSPECT_ROUTE,
  BUNDLE_REGISTRIES_ROUTE,
  MODULE_VERSIONS_ROUTE,
} from '@dsh-workbench/shared/contract/protocol/bundle-install';
import {
  CAPABILITY_ROUTE,
  CHANGES_ROUTE,
  HEALTH_ROUTE,
  INSTALLED_PLUGINS_ROUTE,
  PREFLIGHT_ROUTE,
} from '@dsh-workbench/shared/contract/protocol/host-routes';
import { LONG_TASKS_ROUTE } from '@dsh-workbench/shared/contract/protocol/long-tasks';
import { MARKET_INSTALLED_ROUTE } from '@dsh-workbench/shared/contract/protocol/market-index';
import { PANELS_ROUTE } from '@dsh-workbench/shared/contract/protocol/panels';
import { UNIT_MANIFESTS_ROUTE } from '@dsh-workbench/shared/contract/protocol/unit-manifests';

export {
  BUNDLE_INSPECT_ROUTE,
  BUNDLE_REGISTRIES_ROUTE,
  CAPABILITY_ROUTE,
  CHANGES_ROUTE,
  HEALTH_ROUTE,
  INSTALLED_PLUGINS_ROUTE,
  LONG_TASKS_ROUTE,
  MARKET_INSTALLED_ROUTE,
  MODULE_VERSIONS_ROUTE,
  PANELS_ROUTE,
  PREFLIGHT_ROUTE,
  UNIT_MANIFESTS_ROUTE,
};

export const READ_ROUTES = [
  UNIT_MANIFESTS_ROUTE,
  BUNDLE_REGISTRIES_ROUTE,
  BUNDLE_INSPECT_ROUTE,
  CAPABILITY_ROUTE,
  PANELS_ROUTE,
  MODULE_VERSIONS_ROUTE,
  MARKET_INSTALLED_ROUTE,
  INSTALLED_PLUGINS_ROUTE,
  PREFLIGHT_ROUTE,
  LONG_TASKS_ROUTE,
  CHANGES_ROUTE,
] as const;

export const WRITE_ROUTES = ['provision', 'prefs', 'actions'] as const;
