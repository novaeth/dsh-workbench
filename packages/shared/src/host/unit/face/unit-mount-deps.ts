import type { UnitMountDeps } from './unit-face.js';

const UNIT_MOUNT_DEP_NAMES_TEXT = 'flow sessionIdOf sessionWorkspace workspaceRootOf libInstallCommand surface seam ai drafts manifest ctx logger manifests ownedUnits installable data env libs git commands store values probe bumpFacts longTasks longTaskRuns';

type WordsOf<Text extends string> = Text extends `${infer Head} ${infer Rest}`
  ? readonly [Head, ...WordsOf<Rest>]
  : readonly [Text];

type UnitMountDepNames = WordsOf<typeof UNIT_MOUNT_DEP_NAMES_TEXT>;
type UnitMountDepName = UnitMountDepNames[number];

export const UNIT_MOUNT_DEP_NAMES = UNIT_MOUNT_DEP_NAMES_TEXT.split(' ') as unknown as UnitMountDepNames;

type MissingDep = Exclude<keyof UnitMountDeps, UnitMountDepName>;
type SurplusDep = Exclude<UnitMountDepName, keyof UnitMountDeps>;
const EVERY_DEP_NAMED: MissingDep extends never
  ? SurplusDep extends never
    ? true
    : never
  : never = true;
void EVERY_DEP_NAMED;
