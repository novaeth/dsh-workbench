import type {
  ApprovalInput,
  Translate,
  UnitManifest,
  UnitToolRuntime,
} from '@dsh-workbench/shared';
import { bumpedVersionOf, marketSourceOf, uniqueTrimmedStringsOf } from '@dsh-workbench/shared';
import type { MarketSourcesPayload, PublishPreview } from '@dsh-workbench/shared/contract/protocol/market-index';
import {
  ALL_TOOLS,
  DIY_DEBUG_RESUME_TOOL,
  DIY_DEBUG_START_TOOL,
  DIY_PLAN_TOOL,
  DIY_PUBLISH_TOOL,
  DIY_RECORD_PREPARE_TOOL,
  LONG_TASKS_STOP_TOOL,
  MARKET_DISABLE_TOOL,
  MARKET_ENABLE_TOOL,
  MODULES_INSTALL_BUNDLE_TOOL,
  MODULES_INSTALL_TOOL,
  MODULES_UNINSTALL_PLUGIN_TOOL,
  MODULES_UNINSTALL_TOOL,
  MODULES_UPDATE_DEPENDENCY_TOOL,
  MODULES_UPDATE_PLUGIN_TOOL,
  MODULES_UPDATE_TOOL,
  MODULES_UPDATE_WORKBENCH_TOOL,
  PANELS_FOLLOW_TOOL,
  PANELS_MOVE_TOOL,
  PANELS_RESET_TOOL,
  PANELS_SHOW_TOOL,
} from '@/modules/panels/client';
import { readMarketSources, readPublishPreview } from '@/shared/hooks/data/market-queries';
import {
  debugApprovalRows,
  moduleOperationRows,
  moduleSupplyRows,
  panelApprovalRows,
  planApprovalRows,
  pluginApprovalRows,
  recordApprovalRows,
  stopApprovalRows,
  textOf,
  type ApprovalRow,
} from './approval-rows';

export type { ApprovalRow } from './approval-rows';

const TARGET_KEYS: Readonly<Record<string, string>> = {
  team: 'approval.publish.targetTeam',
  public: 'approval.publish.targetPublic',
  tarball: 'approval.publish.targetTarball',
  git: 'approval.publish.targetGit',
  market: 'approval.publish.targetMarket',
  local: 'approval.publish.targetLocal',
};

const PANEL_APPROVAL_TOOLS: ReadonlySet<string> = new Set([
  PANELS_SHOW_TOOL,
  PANELS_MOVE_TOOL,
  PANELS_RESET_TOOL,
  PANELS_FOLLOW_TOOL,
]);

const MODULE_APPROVAL_TOOLS: ReadonlySet<string> = new Set([
  MODULES_UNINSTALL_TOOL,
  MODULES_INSTALL_BUNDLE_TOOL,
  MODULES_UPDATE_DEPENDENCY_TOOL,
  MODULES_UPDATE_PLUGIN_TOOL,
  MODULES_UNINSTALL_PLUGIN_TOOL,
  MODULES_UPDATE_WORKBENCH_TOOL,
]);

function targetText(target: string, t: Translate): string {
  if (target === '') return t('approval.publish.targetAuto');
  const key = TARGET_KEYS[target];
  return key === undefined ? target : t(key);
}

export function versionLineOf(from: string, asked: string, auto: string | undefined): string {
  if (from === '') return asked === '' ? '—' : asked;
  const target =
    asked === ''
      ? (auto ?? from)
      : /^(major|minor|patch)$/.test(asked)
        ? (bumpedVersionOf(from, asked) ?? asked)
        : asked;
  return target === from ? from : `${from} → ${target}`;
}

export function publishRows(
  args: Readonly<Record<string, unknown>>,
  preview: PublishPreview | null | undefined,
  t: Translate,
): readonly ApprovalRow[] {
  const unit = textOf(args, 'unit');
  const target = textOf(args, 'target');
  const version = textOf(args, 'version');
  const author = textOf(args, 'author');
  const rows: ApprovalRow[] = [
    {
      label: t('approval.publish.module'),
      value:
        preview === undefined
          ? t('approval.publish.reading')
          : preview === null
            ? unit === ''
              ? '—'
              : unit
            : preview.name,
    },
    {
      label: t('approval.publish.version'),
      value:
        preview === undefined
          ? t('approval.publish.reading')
          : preview === null
            ? version === ''
              ? '—'
              : version
            : versionLineOf(preview.version, version, preview.market?.nextVersion),
    },
    { label: t('approval.publish.target'), value: targetText(target, t) },
    {
      label: t('approval.publish.author'),
      value:
        author !== ''
          ? author
          : preview === undefined
            ? t('approval.publish.reading')
            : preview?.author === undefined || preview.author === ''
              ? t('approval.publish.authorMissing')
              : preview.author,
    },
  ];
  const marketTarget = target === 'market' || (target === '' && preview?.market !== undefined);
  if (marketTarget) {
    const asked = uniqueTrimmedStringsOf(args['labels']);
    const labels = asked.length > 0 ? asked : (preview?.labels ?? []);
    rows.push({
      label: t('approval.publish.labels'),
      value:
        preview === undefined && asked.length === 0
          ? t('approval.publish.reading')
          : labels.length === 0
            ? t('approval.publish.labelsNone')
            : labels.join(' · '),
    });
    const category = textOf(args, 'category') || (preview?.category ?? '');
    rows.push({
      label: t('approval.publish.category'),
      value:
        category !== ''
          ? category
          : preview === undefined
            ? t('approval.publish.reading')
            : t('approval.publish.categoryMissing'),
    });
    const known = preview?.categories;
    if (category !== '' && known !== undefined && !known.includes(category)) {
      rows.push({
        label: t('approval.publish.categoryVocabulary'),
        value: known.length === 0 ? t('approval.publish.categoryVocabularyEmpty') : known.join(' · '),
      });
    }
  }
  const claim = preview?.claim;
  if (claim !== undefined && claim.state !== 'new' && claim.state !== 'unknown') {
    if (claim.state === 'unit-taken') {
      rows.push({
        label: t('approval.publish.unit'),
        value: t('approval.publish.unitTaken', { entry: claim.entry }),
      });
    } else if (claim.state === 'path-taken') {
      rows.push({
        label: t('approval.publish.path'),
        value: t('approval.publish.pathTaken', { entry: claim.entry }),
      });
    } else {
      rows.push({
        label: t('approval.publish.owner'),
        value:
          claim.state === 'owned'
            ? claim.owner
            : claim.state === 'unowned'
              ? t('approval.publish.ownerUnowned')
              : t('approval.publish.ownerTaken', { owner: claim.owner }),
      });
    }
  }
  const market = preview?.market;
  if (market !== undefined) {
    rows.push(
      { label: t('approval.publish.repo'), value: market.url },
      { label: t('approval.publish.branch'), value: market.ref ?? t('approval.publish.defaultBranch') },
      { label: t('approval.publish.artifacts'), value: `${market.artifactPath} · ${market.files.join(' · ')}` },
      { label: t('approval.publish.index'), value: market.indexPath },
      { label: t('approval.publish.commits'), value: t('approval.publish.twoCommits') },
    );
  } else if (preview?.registry !== undefined) {
    rows.push({ label: t('approval.publish.registry'), value: preview.registry });
  }
  if (args['refresh'] !== true) {
    rows.push(
      { label: t('approval.publish.gate'), value: t('approval.publish.gateNote') },
      { label: t('approval.publish.risk'), value: t('approval.publish.riskNote') },
    );
  }
  return rows;
}

export function marketSourceRows(
  tool: string,
  args: Readonly<Record<string, unknown>>,
  payload: MarketSourcesPayload | null | undefined,
  t: Translate,
): readonly ApprovalRow[] {
  const id = textOf(args, 'id');
  const source = payload === undefined || payload === null ? undefined : marketSourceOf(payload, id);
  const reading = t('approval.market.reading');
  const rows: ApprovalRow[] = [
    {
      label: t('approval.market.source'),
      value:
        payload === undefined
          ? reading
          : source === undefined
            ? id === ''
              ? '—'
              : id
            : `${source.label}（${source.id}）`,
    },
    { label: t('approval.market.url'), value: source?.url ?? (payload === undefined ? reading : '—') },
    {
      label: t('approval.market.action'),
      value: tool === MARKET_ENABLE_TOOL ? t('approval.market.enable') : t('approval.market.disable'),
    },
  ];
  if (source !== undefined) {
    rows.push({
      label: t('approval.market.policy'),
      value: source.policy === 'artifacts-in-repo' ? t('approval.market.writable') : t('approval.market.readOnly'),
    });
  }
  return rows;
}

export function pluginToolIndexOf(
  manifests: readonly UnitManifest[],
): ReadonlyMap<string, UnitToolRuntime> {
  const index = new Map<string, UnitToolRuntime>();
  for (const manifest of manifests) {
    for (const tool of manifest.tools) {
      if (tool.runtime === undefined) continue;
      index.set(tool.name, tool.runtime);
    }
  }
  return index;
}

export function shellClaimsApprovalDetail(tool: string): boolean {
  return (ALL_TOOLS as readonly string[]).includes(tool);
}

export interface ApprovalScreenDeps {
  readonly pluginTools?: ReadonlyMap<string, UnitToolRuntime> | undefined;
  readonly manifests?: readonly UnitManifest[] | undefined;
  readonly workspace?: string | undefined;
  readonly session?: string | undefined;
}

export interface ApprovalScreenLoaded {
  readonly preview?: PublishPreview | null | undefined;
  readonly marketSources?: MarketSourcesPayload | null | undefined;
}

export type ApprovalScreenId =
  | 'publish'
  | 'market'
  | 'plan'
  | 'plugin'
  | 'supply'
  | 'record'
  | 'stop'
  | 'panel'
  | 'module'
  | 'debug'
  | 'shell'
  | 'undeclared';

export interface ApprovalScreenSpec {
  readonly id: ApprovalScreenId;
  readonly matches: (input: ApprovalInput, deps: ApprovalScreenDeps) => boolean;
  readonly rows: (
    input: ApprovalInput,
    t: Translate,
    deps: ApprovalScreenDeps,
    loaded: ApprovalScreenLoaded,
  ) => readonly ApprovalRow[];
  readonly warn?: (input: ApprovalInput, t: Translate) => string | undefined;
  readonly load?: (input: ApprovalInput, deps: ApprovalScreenDeps) => Promise<ApprovalScreenLoaded> | undefined;
  readonly loadKey?: (input: ApprovalInput, deps: ApprovalScreenDeps) => string;
}

const PREVIEW_ARGS = [
  'unit',
  'version',
  'author',
  'changelogNote',
  'changelogType',
  'target',
  'source',
] as const;

function previewKeyOf(input: ApprovalInput, deps: ApprovalScreenDeps): string {
  return [
    ...PREVIEW_ARGS.map((key) => String(input.args[key] ?? '')),
    deps.workspace ?? '',
    deps.session ?? '',
  ].join('\u0000');
}

function screenOf(
  id: ApprovalScreenId,
  matches: ApprovalScreenSpec['matches'],
  rows: ApprovalScreenSpec['rows'],
  extra: Partial<Pick<ApprovalScreenSpec, 'warn' | 'load' | 'loadKey'>> = {},
): ApprovalScreenSpec {
  return { id, matches, rows, ...extra };
}

export const APPROVAL_SCREENS: readonly ApprovalScreenSpec[] = [
  screenOf(
    'publish',
    (input) => input.tool === DIY_PUBLISH_TOOL,
    (input, t, _deps, loaded) => publishRows(input.args, loaded.preview, t),
    {
      loadKey: previewKeyOf,
      load: (input, deps) => {
        const args = input.args;
        const unit = textOf(args, 'unit');
        if (unit === '') return Promise.resolve({ preview: null });
        const version = textOf(args, 'version');
        const author = textOf(args, 'author');
        const changelog = typeof args['changelogNote'] === 'string' ? args['changelogNote'] : '';
        const changelogType = textOf(args, 'changelogType');
        const target = textOf(args, 'target');
        const source = textOf(args, 'source');
        const workspace = deps.workspace;
        const session = deps.session;
        return readPublishPreview(unit, version, author, changelog, changelogType, workspace, target, source, session).then(
          (response) => ({ preview: response.ok ? response.preview : null }),
        );
      },
    },
  ),
  screenOf(
    'market',
    (input) => input.tool === MARKET_ENABLE_TOOL || input.tool === MARKET_DISABLE_TOOL,
    (input, t, _deps, loaded) => marketSourceRows(input.tool, input.args, loaded.marketSources, t),
    {
      loadKey: () => 'market-sources',
      load: () =>
        readMarketSources().then((response) => ({
          marketSources: response.ok ? { sources: response.sources, selected: response.selected } : null,
        })),
    },
  ),
  screenOf('plan', (input) => input.tool === DIY_PLAN_TOOL, (input, t) => planApprovalRows(input.args, t)),
  screenOf(
    'plugin',
    (input, deps) => deps.pluginTools?.get(input.tool) !== undefined,
    (input, t, deps) => {
      const origin = deps.pluginTools?.get(input.tool);
      return origin === undefined ? [] : pluginApprovalRows(origin, input.args, t);
    },
  ),
  screenOf(
    'supply',
    (input) => input.tool === MODULES_INSTALL_TOOL || input.tool === MODULES_UPDATE_TOOL,
    (input, t, deps) => {
      const id = textOf(input.args, 'id');
      return moduleSupplyRows(deps.manifests?.find((one) => one.id === id), id, t);
    },
  ),
  screenOf('record', (input) => input.tool === DIY_RECORD_PREPARE_TOOL, (input, t) => recordApprovalRows(input.args, t)),
  screenOf('stop', (input) => input.tool === LONG_TASKS_STOP_TOOL, (input, t) => stopApprovalRows(input.args, t), {
    warn: (_input, t) => t('approval.longTask.signal'),
  }),
  screenOf('panel', (input) => PANEL_APPROVAL_TOOLS.has(input.tool), (input, t) => panelApprovalRows(input.tool, input.args, t)),
  screenOf('module', (input) => MODULE_APPROVAL_TOOLS.has(input.tool), (input, t) =>
    moduleOperationRows(input.tool, input.args, t),
  ),
  screenOf(
    'debug',
    (input) => input.tool === DIY_DEBUG_START_TOOL || input.tool === DIY_DEBUG_RESUME_TOOL,
    (input, t) => debugApprovalRows(input.tool, input.args, t),
  ),
  screenOf('shell', (input) => shellClaimsApprovalDetail(input.tool), () => []),
  screenOf(
    'undeclared',
    (input, deps) => deps.manifests?.flatMap((one) => one.tools).find((one) => one.name === input.tool)?.writes === true,
    () => [],
    { warn: (_input, t) => t('approval.missingDetail') },
  ),
];

export interface ApprovalScreenView {
  readonly screen: ApprovalScreenId;
  readonly rows: readonly ApprovalRow[];
  readonly warn?: string | undefined;
}

export function approvalScreenOf(
  input: ApprovalInput,
  deps: ApprovalScreenDeps = {},
): ApprovalScreenSpec | undefined {
  return APPROVAL_SCREENS.find((screen) => screen.matches(input, deps));
}

export function approvalViewOf(
  input: ApprovalInput,
  t: Translate,
  deps: ApprovalScreenDeps = {},
  loaded: ApprovalScreenLoaded = {},
): ApprovalScreenView | undefined {
  const screen = approvalScreenOf(input, deps);
  if (screen === undefined) return undefined;
  const warn = screen.warn?.(input, t);
  return {
    screen: screen.id,
    rows: screen.rows(input, t, deps, loaded),
    ...(warn === undefined ? {} : { warn }),
  };
}
