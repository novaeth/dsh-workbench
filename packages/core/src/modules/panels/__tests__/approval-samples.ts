import type { LongTaskSnapshot } from '@dsh-workbench/shared/host-internal/longtask';
import type { LongTaskTreeRuns } from '@dsh-workbench/shared/host-internal/unit';
import type { LongTaskRunsLookup } from '../model/tools/long-task-tools';
import { stageOf } from '../../../shared/api/host/__tests__/long-task-fixtures';
import {
  DIY_BUILD_TOOL,
  DIY_DEBUG_PAUSE_TOOL,
  DIY_DEBUG_RESUME_TOOL,
  DIY_DEBUG_START_TOOL,
  DIY_DEBUG_STOP_TOOL,
  DIY_GATE_TOOL,
  DIY_INSTALL_TOOL,
  DIY_PUBLISH_TOOL,
  DIY_RECORD_PREPARE_TOOL,
  DIY_SHOW_TOOL,
  DIY_TOOLS,
  LONG_TASKS_STOP_TOOL,
  MODULES_INSTALL_BUNDLE_TOOL,
  MODULES_INSTALL_TOOL,
  MODULES_UNINSTALL_PLUGIN_TOOL,
  MODULES_UNINSTALL_TOOL,
  MODULES_UPDATE_DEPENDENCY_TOOL,
  MODULES_UPDATE_PLUGIN_TOOL,
  MODULES_UPDATE_TOOL,
  MODULES_UPDATE_WORKBENCH_TOOL,
  MARKET_ENABLE_TOOL,
  MARKET_DISABLE_TOOL,
  PANELS_FOLLOW_TOOL,
  PANELS_HIDE_TOOL,
  PANELS_MOVE_TOOL,
  PANELS_RESET_TOOL,
  PANELS_SHOW_TOOL,
  WRITE_TOOLS,
  DIY_PLAN_TOOL,
  panelsUnit,
} from '../unit';

export const writers = panelsUnit.tools.filter((tool) => tool.writes);

export const WRITE_CALLS: Readonly<Record<string, unknown>> = {
  [PANELS_SHOW_TOOL]: { id: 'issues' },
  [PANELS_HIDE_TOOL]: { id: 'issues' },
  [PANELS_MOVE_TOOL]: { id: 'issues', index: 0 },
  [PANELS_RESET_TOOL]: {},
  [PANELS_FOLLOW_TOOL]: { id: 'issues' },
  [MODULES_INSTALL_TOOL]: { id: 'inventory' },
  [MODULES_UPDATE_TOOL]: { id: 'inventory' },
  [MODULES_UNINSTALL_TOOL]: { id: 'inventory' },
  [MODULES_INSTALL_BUNDLE_TOOL]: { spec: '@scope/mod@1.2.3' },
  [MODULES_UPDATE_DEPENDENCY_TOOL]: { id: 'extension:demo' },
  [MODULES_UPDATE_PLUGIN_TOOL]: { plugin: 'inventory' },
  [MODULES_UNINSTALL_PLUGIN_TOOL]: { plugin: 'inventory' },
  [MODULES_UPDATE_WORKBENCH_TOOL]: {},
  [MARKET_ENABLE_TOOL]: {},
  [MARKET_DISABLE_TOOL]: {},
  [DIY_RECORD_PREPARE_TOOL]: { unit: 'demo', url: 'https://inventory.example.com/env', doing: '发布' },
  [DIY_BUILD_TOOL]: { unit: 'demo' },
  [DIY_GATE_TOOL]: { unit: 'demo' },
  [DIY_INSTALL_TOOL]: { unit: 'demo' },
  [DIY_PUBLISH_TOOL]: { unit: 'demo', target: 'team', version: 'patch' },
  [DIY_SHOW_TOOL]: { unit: 'demo' },
  [DIY_DEBUG_START_TOOL]: { unit: 'demo' },
  [DIY_DEBUG_PAUSE_TOOL]: {},
  [DIY_DEBUG_RESUME_TOOL]: {},
  [DIY_DEBUG_STOP_TOOL]: {},
  [DIY_PLAN_TOOL]: { destination: 'board', summary: '盯库存低于 10 的' },
  [LONG_TASKS_STOP_TOOL]: { unit: 'inventory', id: 'run-1' },
};

export function stopRuns(
  options: { readonly session?: string | undefined; readonly target?: string | undefined } = {},
): LongTaskRunsLookup {
  const snapshot: LongTaskSnapshot = {
    id: 'run-1',
    key: 'release',
    workspace: '/w/x',
    target: options.target ?? 'env-prod',
    status: 'running',
    progress: { done: 0, total: 1 },
    stages: [stageOf({ id: 'step', title: '发布', state: 'running' })],
    startedAt: '2026-10-21T00:00:00.000Z',
    at: '2026-10-21T00:00:00.000Z',
    ...(options.session === undefined ? {} : { session: options.session }),
    seen: false,
  };
  const facade: LongTaskTreeRuns = {
    recent: () => [snapshot],
    current: () => [snapshot],
    snapshot: (id) => (id === 'run-1' ? snapshot : null),
    stop: () => true,
    seen: () => false,
    recheck: () => false,
    answer: () => false,
    stoppableOf: () => true,
  };
  return () => new Map([['inventory', facade]]);
}

export const ALLOWED_WRITES = new Set<string>([
  ...DIY_TOOLS.filter((one) => one !== DIY_PUBLISH_TOOL),
  PANELS_HIDE_TOOL,
  DIY_DEBUG_PAUSE_TOOL,
  DIY_DEBUG_STOP_TOOL,
]);

export const ASK_TOOLS = WRITE_TOOLS.filter((name) => !ALLOWED_WRITES.has(name));
