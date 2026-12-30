import type { DshHostContext } from '@dsh-workbench/shared/host-internal/base';
import type { AdapterSet } from '@dsh-workbench/shared/host-internal/adapters';
import type { Seam } from '@dsh-workbench/shared/host-internal/seam';
import { ADAPTER_SET_API_VERSION } from '@dsh-workbench/shared/host-internal/adapters';
import { runningVersionOf } from '@dsh-workbench/shared/host-internal/runtime';
import { seamOf } from '@dsh-workbench/shared/host-internal/seam';
import { declaredPluginCommands, profileDirOf } from '@dsh-workbench/shared/host-internal/supply';
import {
  createCommandReader,
  createDataReader,
  createGitReader,
  createLibReader,
  opencliBrowserBridge,
  opencliCommandOf,
  opencliRuntimeOf,
  sessionDialectOf,
  sessionStateDir,
  type QueueWaitEvent,
  type SaveBytesInput,
} from '@dsh-workbench/adapter-runtime';
import { createHostActions } from '@dsh-workbench/shared/host-internal/unit';
import { createProbePort, createSupplyPort, readSelfUpdateView } from '@dsh-workbench/adapter-probe';
import { createPluginSurface } from './plugin-surface.js';
import { createRuntimePort } from './runtime-port.js';

export const DEFAULT_ADAPTER_SET_ID = '@dsh-workbench/adapters-default';

interface HostAttachmentStore {
  saveFile?(input: { data: Uint8Array; mediaType?: string; name?: string }): Promise<unknown>;
  saveImage(input: { data: Uint8Array; mediaType: string; name?: string }): Promise<unknown>;
}

export interface DefaultAdapterSetOptions {
  readonly seam?: Seam | undefined;
  readonly logger?: { info?(message: string): void; warn?(message: string): void } | undefined;
}

export function createAdapterSet(ctx: DshHostContext, options: DefaultAdapterSetOptions = {}): AdapterSet {
  const seam = options.seam ?? seamOf(ctx);
  const logger = options.logger ?? ctx.logger;
  const runtime = createRuntimePort();
  const opencli = opencliCommandOf(ctx);
  const supply = createSupplyPort({
    ...(seam === undefined ? {} : { seam }),
    command: opencli.command,
    instance: runtime.probeInstance,
  });
  const attachments = ctx.get('attachments') as unknown as HostAttachmentStore | undefined;
  const saveBytes =
    attachments === undefined
      ? undefined
      : async (input: SaveBytesInput): Promise<unknown> => {
          const payload = { data: input.data, mediaType: input.contentType, name: input.name };
          const image = input.contentType.startsWith('image/');
          const first = image ? attachments.saveImage : attachments.saveFile;
          const second = image ? attachments.saveFile : attachments.saveImage;
          try {
            if (first !== undefined) return await first.call(attachments, payload);
          } catch (error) {
            if (second === undefined) throw error;
            return second.call(attachments, payload);
          }
          if (second !== undefined) return second.call(attachments, payload);
          throw new Error('宿主没有可用的附件服务');
        };
  const onQueue =
    logger?.info === undefined
      ? undefined
      : (event: QueueWaitEvent): void => {
          if (event.outcome === 'acquired' && event.waitedMs < 200) return;
          logger.info?.(`data ${event.session} ${event.outcome} after ${String(event.waitedMs)}ms`);
        };
  return {
    apiVersion: ADAPTER_SET_API_VERSION,
    id: DEFAULT_ADAPTER_SET_ID,
    version: runningVersionOf(import.meta.url) ?? '0.0.0',
    data: createDataReader({
      seam,
      command: opencli.command,
      dialectOf: () => sessionDialectOf(opencliRuntimeOf(ctx).report.cli),
      sessionRegistryDir: sessionStateDir(),
      ...(onQueue === undefined ? {} : { onQueue }),
      ...(saveBytes === undefined ? {} : { saveBytes }),
    }),
    libs: createLibReader(),
    browserBridge: opencliBrowserBridge(ctx),
    ...(seam === undefined
      ? {}
      : {
          git: createGitReader({ seam, ...(logger === undefined ? {} : { logger }) }),
          commands: createCommandReader({ seam, source: 'unit' }),
        }),
    supply: supply.env,
    modules: supply.modules,
    profile: {
      dirOf: profileDirOf,
      selfUpdateView: (profile: string) => readSelfUpdateView(profile),
    },
    probe: createProbePort({ instance: runtime.probeInstance }),
    runtime,
    plugins: createPluginSurface({
      seam,
      command: opencli.command,
      declaredPluginCommands,
      ...(logger === undefined ? {} : { logger }),
    }),
    actions: createHostActions(),
  };
}
