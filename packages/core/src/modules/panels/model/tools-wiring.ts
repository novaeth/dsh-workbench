import type { UnitManifest } from '@dsh-workbench/shared';
import type { DshHostContext } from '@dsh-workbench/shared/host-internal/base';
import { hostSurface } from '@dsh-workbench/shared/host-internal/platform';
import type { UnitMountDeps } from '@dsh-workbench/shared/host-internal/unit';
import { basename } from 'node:path';
import { registeredWorkspacePathOf } from '@/shared/api/host/workbench/workspace-root';
import { publishPreviewOf } from '@/shared/api/host/diy-recon/diy-publish-preview';
import type { PrereleaseChannelsOf } from '@/shared/api/host/workbench/prerelease-channels';
import { recordFlowOf } from './flow/runs';
import type { PanelsService } from './service';
import type { DiyWiring } from './diy-wiring';
import type { MarketWiring } from './market-wiring';
import { registerPanelsToolSurface } from './tools/tool-surface';
import { registerUnitSkills } from './unit/unit-skills';
import { unitSkillsDepsOf } from './unit/unit-catalog';

export interface ToolWiringInput {
  readonly ctx: DshHostContext;
  readonly logger?: UnitMountDeps['logger'];
  readonly manifests: () => readonly UnitManifest[];
  readonly profileDir: string | null;
  readonly toolbox: DiyWiring['toolbox'];
  readonly panels: PanelsService;
  readonly values?: UnitMountDeps['values'];
  readonly market: MarketWiring['tools'];
  readonly debug: DiyWiring['debug'];
  readonly state: DiyWiring['diyState'];
  readonly readPrereleaseChannels: PrereleaseChannelsOf;
  readonly installRuns: DiyWiring['installRuns'];
  readonly record: DiyWiring['record'];
  readonly diyRuns: DiyWiring['diyRuns'];
  readonly longTaskRuns?: UnitMountDeps['longTaskRuns'];
  readonly inferredAuthor: (root: string, unit: string) => Promise<string | undefined>;
}

export function assembleTools(input: ToolWiringInput): () => Array<() => void> {
  const { ctx, logger, manifests, toolbox, panels } = input;
  return () => [
    ...registerPanelsToolSurface(ctx, {
      toolbox,
      panels,
      ...(input.values === undefined ? {} : { values: input.values }),
      ...input.market,
      debug: input.debug,
      previewOf: publishPreviewOf,
      inferredAuthorOf: input.inferredAuthor,
      state: input.state,
      readPrereleaseChannels: input.readPrereleaseChannels,
      ...(input.installRuns === undefined ? {} : { installRuns: input.installRuns }),
      record: input.record,
      recordFlow: recordFlowOf(input.diyRuns),
      deployment: hostSurface({ profile: input.profileDir === null ? undefined : basename(input.profileDir) }).deployment,
      ...(input.longTaskRuns === undefined ? {} : { longTaskRuns: input.longTaskRuns }),
      diyRuns: input.diyRuns,
    }),
    ...registerUnitSkills(
      unitSkillsDepsOf({
        ctx,
        manifests,
        toolbox,
        panels,
        ...(logger === undefined ? {} : { logger }),
        workspaceOf: (cwd) => registeredWorkspacePathOf(ctx, cwd),
      }),
    ),
  ];
}
