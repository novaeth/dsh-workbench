import type { UnitManifest } from '@dsh-workbench/shared';
import type { DshHostContext } from '@dsh-workbench/shared/host-internal/base';
import type { hostSurface } from '@dsh-workbench/shared/host-internal/platform';
import type { UnitMountDeps } from '@dsh-workbench/shared/host-internal/unit';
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
  readonly panels: PanelsService;
  readonly diy: DiyWiring;
  readonly market: MarketWiring['tools'];
  readonly values?: UnitMountDeps['values'];
  readonly longTaskRuns?: UnitMountDeps['longTaskRuns'];
  readonly deployment: ReturnType<typeof hostSurface>['deployment'];
  readonly readPrereleaseChannels: PrereleaseChannelsOf;
  readonly inferredAuthor: (root: string, unit: string) => Promise<string | undefined>;
}

export function assembleTools(input: ToolWiringInput): () => Array<() => void> {
  const { ctx, logger, manifests, panels, diy } = input;
  return () => [
    ...registerPanelsToolSurface(ctx, {
      toolbox: diy.toolbox,
      panels,
      ...(input.values === undefined ? {} : { values: input.values }),
      ...input.market,
      debug: diy.debug,
      previewOf: publishPreviewOf,
      inferredAuthorOf: input.inferredAuthor,
      state: diy.diyState,
      readPrereleaseChannels: input.readPrereleaseChannels,
      installRuns: diy.installRuns,
      record: diy.record,
      recordFlow: recordFlowOf(diy.diyRuns),
      deployment: input.deployment,
      ...(input.longTaskRuns === undefined ? {} : { longTaskRuns: input.longTaskRuns }),
      diyRuns: diy.diyRuns,
    }),
    ...registerUnitSkills(
      unitSkillsDepsOf({
        ctx,
        manifests,
        toolbox: diy.toolbox,
        panels,
        ...(logger === undefined ? {} : { logger }),
        workspaceOf: (cwd) => registeredWorkspacePathOf(ctx, cwd),
      }),
    ),
  ];
}
