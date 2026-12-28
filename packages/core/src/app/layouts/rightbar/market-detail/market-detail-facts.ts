import { marketInstallTarget, type RuntimeStatus, type Translate } from '@dsh-workbench/shared';
import type { InstalledPackageInfo } from '@dsh-workbench/shared/contract/protocol/market-index';
import type { MarketRow } from '../market-rows/market-row-types';
import type { SharedRow } from './market-shared-rows';

export interface MarketDetailFact {
  readonly labelKey: string;
  readonly value: string;
  readonly code?: boolean;
  readonly link?: boolean;
  readonly tags?: readonly string[];
  readonly action?: {
    readonly labelKey: string;
    readonly onClick: () => void;
  };
}

export interface MarketDetailFactsOptions {
  readonly onEditRegistry?: (() => void) | undefined;
  readonly registryOverride?: string | null | undefined;
}

const DIRECT_SOURCE = /^(?:git\+|git:|github:|gitlab:|bitbucket:|https?:|ssh:|file:|link:|workspace:|\.{0,2}\/|\/)/i;

export function isDirectSourceSpec(spec: string | undefined): boolean {
  return DIRECT_SOURCE.test((spec ?? '').trim());
}

export function localPathOf(row: MarketRow): string | undefined {
  const spec = row.spec?.trim() ?? '';
  const prefixed = /^(?:link:|file:)(.+)$/i.exec(spec)?.[1]?.trim() ?? '';
  if (prefixed !== '') return prefixed;
  if (/^(?:\.{0,2}\/|\/)/.test(spec)) return spec;
  if (row.kind === 'plugin' && row.local === true) {
    const path = row.pkg?.trim() ?? '';
    if (path !== '') return path;
  }
  return undefined;
}

export function installSourceOf(
  row: MarketRow,
  t: Translate,
  registryOverride?: string | null | undefined,
): { readonly text: string; readonly code: boolean } {
  const spec = row.spec?.trim() ?? '';
  const linked = /^(?:link:|file:)/i.test(spec);
  if (row.local === true || linked) {
    const path = localPathOf(row);
    if (path !== undefined) return { text: path, code: false };
    return { text: t('panels.market.detailLocalDirectory'), code: false };
  }
  if (spec !== '' && isDirectSourceSpec(spec)) return { text: spec, code: true };
  const registry = (registryOverride === undefined ? row.registry : registryOverride)?.trim() ?? '';
  if (registry !== '') return { text: registry, code: true };
  return { text: t('panels.market.detailUnknown'), code: false };
}

function addFact(
  facts: MarketDetailFact[],
  labelKey: string,
  value: string | undefined,
  code = false,
): void {
  if (typeof value !== 'string' || value.trim() === '') return;
  facts.push({ labelKey, value, ...(code ? { code: true } : {}) });
}

function addRegistryFact(
  facts: MarketDetailFact[],
  value: string,
  onEdit: (() => void) | undefined,
): void {
  if (value.trim() === '') return;
  facts.push({
    labelKey: 'panels.market.detailRegistry',
    value,
    code: true,
    ...(onEdit === undefined
      ? {}
      : { action: { labelKey: 'panels.market.registryEdit', onClick: onEdit } }),
  });
}

function addManagedRegistry(
  facts: MarketDetailFact[],
  t: Translate,
  registry: string,
  onEdit: (() => void) | undefined,
): void {
  if (registry !== '') {
    addRegistryFact(facts, registry, onEdit);
    return;
  }
  if (onEdit === undefined) return;
  facts.push({
    labelKey: 'panels.market.detailRegistry',
    value: t('panels.market.registryFollow'),
    action: { labelKey: 'panels.market.registryEdit', onClick: onEdit },
  });
}

function httpUrlOf(value: string): string | undefined {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:' ? value : undefined;
  } catch {
    return undefined;
  }
}

function infoFactsOf(info: InstalledPackageInfo | null | undefined): MarketDetailFact[] {
  if (info === null || info === undefined) return [];
  const facts: MarketDetailFact[] = [];
  addFact(facts, 'panels.market.detailAuthor', info.author);
  const homepage = typeof info.homepage === 'string' ? httpUrlOf(info.homepage.trim()) : undefined;
  if (homepage !== undefined) {
    facts.push({ labelKey: 'panels.market.detailHomepage', value: homepage, link: true });
  }
  if (info.keywords.length > 0) {
    facts.push({
      labelKey: 'panels.market.detailKeywords',
      value: info.keywords.join(' · '),
      tags: info.keywords,
    });
  }
  return facts;
}

export interface MarketRuntimeFact {
  readonly label: string;
  readonly version?: string;
  readonly ready: boolean;
  readonly note?: string;
  readonly extension?: string;
  readonly connectivityMs?: number;
  readonly stale?: boolean;
}

export function marketDetailFacts(
  row: MarketRow,
  t: Translate,
  info?: InstalledPackageInfo | null,
  runtime?: MarketRuntimeFact | undefined,
  options?: MarketDetailFactsOptions | undefined,
): readonly MarketDetailFact[] {
  const facts: MarketDetailFact[] = infoFactsOf(info);
  const source = installSourceOf(row, t, options?.registryOverride);
  const managed = row.registryManaged === true;
  const registry = (options?.registryOverride === undefined ? row.registry : options.registryOverride)?.trim() ?? '';
  const unknownSource = source.text === t('panels.market.detailUnknown');
  if (!(managed && (source.text === registry || (registry === '' && unknownSource)))) {
    addFact(facts, 'panels.market.detailSource', source.text, source.code);
  }
  if (row.kind === 'plugin') {
    addFact(facts,
      'panels.market.detailPluginName',
      row.label !== undefined && row.label !== row.pkg ? row.label : undefined,
    );
    if (managed) {
      addManagedRegistry(facts, t, registry, options?.onEditRegistry);
    } else {
      addFact(facts,
        'panels.market.detailRegistry',
        registry !== '' && source.text !== registry ? registry : undefined,
        true,
      );
    }
    addFact(facts,
      'panels.market.detailInstalledAt',
      row.installedAt === undefined ? undefined : row.installedAt.slice(0, 10),
    );
    if (row.runtimeProblem !== undefined) {
      addFact(
        facts,
        'panels.market.detailRuntime',
        t('panels.market.detailRuntimeMismatch', {
          runtime: row.runtimeProblem.label,
          need: row.runtimeProblem.need,
          have: row.runtimeProblem.have,
        }),
      );
    }
  } else {
    if (managed) {
      addManagedRegistry(facts, t, registry, options?.onEditRegistry);
    }
    addFact(facts,
      'panels.market.detailSpec',
      row.spec !== undefined && source.text !== row.spec ? row.spec : undefined,
      true,
    );
    addFact(facts, 'panels.market.detailUnit', row.kind === 'workbench' ? undefined : row.id, true);
  }
  if (row.kind === 'workbench' && runtime !== undefined) {
    addFact(
      facts,
      'panels.market.detailRuntime',
      runtime.ready
        ? `${runtime.label}${runtime.version === undefined ? '' : ` ${runtime.version}`} · ${t('panels.market.detailRuntimeReady')}`
        : `${runtime.label} · ${runtime.note ?? t('panels.market.detailRuntimeUnknown')}`,
    );
    if (runtime.extension !== undefined) {
      addFact(facts, 'panels.market.detailExtension', t('panels.market.detailExtensionValue', { version: runtime.extension }));
    }
    if (runtime.connectivityMs !== undefined) {
      addFact(facts, 'panels.market.detailBridge', t('panels.market.detailBridgeValue', { ms: String(runtime.connectivityMs) }));
    }
    if (runtime.stale === true) {
      addFact(facts, 'panels.market.detailBridge', t('panels.market.detailBridgeStale'));
    }
  }
  addFact(facts, 'panels.market.detailVersion', row.version?.installed);
  addFact(facts,
    'panels.market.detailLatest',
    row.version?.latest !== undefined && row.version.latest !== row.version.installed
      ? row.version.latest
      : undefined,
  );
  if (row.market !== undefined) {
    addFact(facts, 'panels.market.detailMarket', row.market.sourceLabel);
    if (row.market.source.type === 'git') {
      addFact(facts, 'panels.market.detailRepository', row.market.source.url);
      addFact(facts, 'panels.market.detailCommit', row.market.source.commit, true);
      addFact(facts, 'panels.market.detailDirectory', row.market.source.path, true);
    }
    if (row.pkg !== undefined) {
      const target = marketInstallTarget(row.pkg, row.market.version, row.market.source);
      addFact(facts, 'panels.market.detailUpdateSource', target.spec, true);
      addFact(facts, 
        'panels.market.detailUpdateVersion',
        row.version?.latest === row.market.version ? undefined : row.market.version,
      );
    }
  }
  return facts;
}

export function sharedDetailFacts(
  row: SharedRow,
  t: Translate,
  info?: InstalledPackageInfo | null,
): readonly MarketDetailFact[] {
  const facts: MarketDetailFact[] = infoFactsOf(info);
  const source =
    row.source === undefined
      ? undefined
      : row.source.kind === 'npm'
        ? (row.source.registry ?? t('panels.market.detailUnknown'))
        : row.source.text;
  addFact(facts, 'panels.market.detailSource', source, row.source?.kind !== 'local');
  addFact(facts,
    'panels.market.detailKind',
    t(row.kind === 'extension' ? 'panels.market.sharedKindPlugin' : 'panels.market.sharedKindLib'),
  );
  addFact(facts, 'panels.market.detailVersion', row.version?.installed);
  addFact(facts,
    'panels.market.detailLatest',
    row.version?.latest !== undefined && row.version.latest !== row.version.installed
      ? row.version.latest
      : undefined,
  );
  addFact(facts,
    'panels.market.detailSharedUsedBy',
    row.usedByKeys.map((key) => t(key)).join(t('panels.market.listSeparator')),
  );
  return facts;
}

export function workbenchRuntimeFact(
  runtimes: Readonly<Record<string, RuntimeStatus>> | undefined,
  label: string,
  resolveNote: (text: { readonly zh: string; readonly en: string }) => string,
): MarketRuntimeFact | undefined {
  const entry = Object.entries(runtimes ?? {})[0];
  if (entry === undefined) return undefined;
  const [id, status] = entry;
  const text = label ?? '';
  const name = text.trim() === '' ? id : text.trim();
  return {
    label: name,
    ...(status.version === undefined ? {} : { version: status.version }),
    ready: status.ready === true,
    ...(status.note === undefined ? {} : { note: resolveNote(status.note) }),
    ...(status.bridge?.extension === undefined ? {} : { extension: status.bridge.extension }),
    ...(status.bridge?.connectivityMs === undefined
      ? {}
      : { connectivityMs: status.bridge.connectivityMs }),
    ...(status.bridge?.stale === true ? { stale: true } : {}),
  };
}
