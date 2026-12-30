import type { PluginSurface } from '@dsh-workbench/shared/host-internal/adapters';
import type { Seam } from '@dsh-workbench/shared/host-internal/seam';
import { createOpencli } from '@dsh-workbench/adapter-runtime';
import { createDeclarationLookup } from '@dsh-workbench/shared/host-internal/supply';
import { createPluginCatalog, createPluginUnits } from '@dsh-workbench/adapter-supply';

export function createPluginSurface(options: {
  readonly seam?: Seam | undefined;
  readonly command: string;
  readonly logger?: { info?(message: string): void; warn?(message: string): void } | undefined;
  readonly declaredPluginCommands: (profileDir: string | null) => ReadonlyMap<string, ReadonlySet<string>>;
}): PluginSurface {
  return {
    declarationLookup: createDeclarationLookup,

    declaredPluginCommands: options.declaredPluginCommands,

    createUnits(input) {
      const seam = options.seam;
      if (seam === undefined) throw new Error('没有执行缝，无法启动插件的命令面。');
      const catalog = createPluginCatalog({ seam, command: options.command });
      return createPluginUnits({
        registry: input.registry as never,
        catalog,
        rows: input.rows,
        declared: input.declared,
        opencliFor: (plugin) =>
          createOpencli({ seam, plugin, command: options.command, logger: options.logger }),
        ...(input.toolNames === undefined ? {} : { toolNames: input.toolNames }),
        ...(input.logger === undefined ? {} : { logger: input.logger }),
      });
    },
  };
}
