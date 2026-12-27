import { describe, expect, it } from 'vitest';
import { BUNDLE_REGISTRIES_ROUTE, RESTART_REASONS } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import { CONFIG_SYNC_ROUTE } from '@dsh-workbench/shared/contract/protocol/config-sync';
import { DIY_PRESET_ID } from '@dsh-workbench/shared/contract/protocol/diy';
import { DSH_PLUGINS_ROUTE } from '@dsh-workbench/shared/contract/protocol/dsh-plugins';
import { LONG_TASKS_ROUTE } from '@dsh-workbench/shared/contract/protocol/long-tasks';
import type { HostSurface } from '@dsh-workbench/shared/contract/protocol/platform';
import { WAKE_BROWSER_ROUTE } from '@dsh-workbench/shared/contract/protocol/preflight-wake';
import { PROFILE_CREATE_ROUTE } from '@dsh-workbench/shared/contract/protocol/profile-create';
import { RECENT_SEATS_ROUTE } from '@dsh-workbench/shared/contract/protocol/recent-seats';
import { SIDEBAR_EDITION_ROUTE } from '@dsh-workbench/shared/contract/protocol/sidebar-edition';
import { UNIT_MANIFESTS_ROUTE } from '@dsh-workbench/shared/contract/protocol/unit-manifests';

describe('kernel contract', () => {
  it('keeps the route ids and static unions stable', () => {
    expect([
      BUNDLE_REGISTRIES_ROUTE,
      CONFIG_SYNC_ROUTE,
      DSH_PLUGINS_ROUTE,
      LONG_TASKS_ROUTE,
      WAKE_BROWSER_ROUTE,
      PROFILE_CREATE_ROUTE,
      RECENT_SEATS_ROUTE,
      SIDEBAR_EDITION_ROUTE,
      UNIT_MANIFESTS_ROUTE,
    ]).toEqual([
      'bundle-registries',
      'config-sync',
      'dsh-plugins',
      'long-tasks',
      'wake-browser',
      'profile-create',
      'recent-seats',
      'sidebar-edition',
      'unit-manifests',
    ]);
    expect(DIY_PRESET_ID).toBe('workbench-diy');
    expect(RESTART_REASONS.length).toBeGreaterThan(0);
    const surface = null as HostSurface | null;
    expect(surface).toBeNull();
  });
});
