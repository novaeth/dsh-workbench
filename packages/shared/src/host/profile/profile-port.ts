import type { DshHostContext } from '../../api/dsh.js';
import { adaptersOf } from '../adapters/adapters.js';
import type { ProfilePort } from '../adapters/port-types.js';
import { profileDirOf } from '../supply/install/installed-module.js';
export type { ProfilePort } from '../adapters/port-types.js';


export function profilePortOf(ctx: DshHostContext): ProfilePort {
  return adaptersOf(ctx).profile ?? { dirOf: profileDirOf, selfUpdateView: () => undefined };
}
