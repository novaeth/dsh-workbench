import type { SceneExpectation } from '../lib/types.js';
import { ADD_EXPECTATIONS } from './add.js';
import { AUDIT_EXPECTATIONS } from './audit.js';
import { BOOT_EXPECTATIONS } from './boot.js';
import { EDITION_EXPECTATIONS } from './edition.js';
import { LONG_TASK_EXPECTATIONS } from './long-task.js';
import { MARKET_EXPECTATIONS } from './market.js';
import { MARKET_INTERMEDIATE_EXPECTATIONS } from './market-intermediate.js';
import { MARKET_PROGRESS_EXPECTATIONS } from './market-progress.js';
import { PANEL_EXPECTATIONS } from './panel.js';
import { SLOW_EXPECTATIONS } from './slow.js';
import { STATE_EXPECTATIONS } from './state-faults.js';
import { WORKBENCH_EXPECTATIONS } from './workbench.js';

export const SCENE_EXPECTATIONS: Readonly<Record<string, SceneExpectation>> = {
  ...ADD_EXPECTATIONS,
  ...AUDIT_EXPECTATIONS,
  ...BOOT_EXPECTATIONS,
  ...EDITION_EXPECTATIONS,
  ...LONG_TASK_EXPECTATIONS,
  ...MARKET_EXPECTATIONS,
  ...MARKET_INTERMEDIATE_EXPECTATIONS,
  ...MARKET_PROGRESS_EXPECTATIONS,
  ...PANEL_EXPECTATIONS,
  ...SLOW_EXPECTATIONS,
  ...STATE_EXPECTATIONS,
  ...WORKBENCH_EXPECTATIONS,
};
