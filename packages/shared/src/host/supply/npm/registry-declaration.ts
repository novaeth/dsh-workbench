import type { Seam } from '../../seam/run.js';
import { parseJsonLoose } from '../../../lib/text.js';
import { VERSION_CHECK_TIMEOUT_MS, VERSION_CHECK_TTL_MS } from '../../../config/constants.js';
import { asRecord } from '../../../contract/guards.js';
import { createRegistryView } from './registry-view.js';

export interface RegistryDshLookup {
  readonly readable: boolean;
  readonly raw: unknown;
}

export interface RegistryLookup {
  registryDshOf(options: RegistryDshOptions): Promise<RegistryDshLookup>;
  registryDeclarationOf(options: RegistryDeclarationOptions): Promise<unknown | undefined>;
}

interface RegistryDshOptions {
  readonly seam: Seam;
  readonly name: string;
  readonly registry?: string | undefined;
  readonly force?: boolean;
  readonly cacheDir?: string | undefined;
}

interface RegistryDeclarationOptions extends RegistryDshOptions {
  readonly registry: string;
}

export function createRegistryLookup(): RegistryLookup {
  const view = createRegistryView();
  const cache = view.cache<{ readonly raw: unknown }>();
  async function dshOf(options: RegistryDshOptions): Promise<RegistryDshLookup> {
    const { seam, name, registry, force = false, cacheDir } = options;
    const key = `${registry ?? ''}|${name}`;
    const hit = cache.get(key);
    if (!force && hit !== undefined) return { readable: true, raw: hit.raw };

    const found = await view.read({
      seam,
      target: name,
      fields: ['dsh'],
      json: true,
      ...(registry === undefined ? {} : { registry }),
      ...(cacheDir === undefined ? {} : { cacheDir }),
      timeoutMs: VERSION_CHECK_TIMEOUT_MS,
      fallback: 'never',
    });
    const parsed = found.ok ? parseJsonLoose(found.stdout) : undefined;
    if (parsed === undefined) return { readable: false, raw: undefined };
    cache.set(key, { raw: parsed }, VERSION_CHECK_TTL_MS);
    return { readable: true, raw: parsed };
  }
  return {
    registryDshOf: (options) => dshOf(options),
    registryDeclarationOf: async (options) => {
      const found = await dshOf(options);
      return found.readable ? asRecord(found.raw)?.workbench : undefined;
    },
  };
}
