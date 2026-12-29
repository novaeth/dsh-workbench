import { parse } from 'yaml';
import type { DshAgentPresetDefinition, DshAgentPresetDocument } from '../../api/dsh.js';
import { DIY_PRESET_ID, DIY_PRESET_SOURCE_DEFAULT } from '../../contract/protocol/diy.js';
import { presetSourceNameOf } from '../../lib/preset-name.js';

export { presetSourceNameOf } from '../../lib/preset-name.js';

/** DIY preset 在模式菜单里的名字。 */
export const DIY_PRESET_NAME = '工作台 DIY 模式';

/** DIY preset 在模式菜单里的说明。 */
export const DIY_PRESET_DESCRIPTION =
  '查看或调整这个工作区的面板，也可以为它新建一块内容。任何工作区都能使用（空项目也可以）；agent 会查看面板、抓取请求，必要时创建模块并安装。不需要写代码。';

/** DIY preset 在模式菜单里的排序（排在 dsh 出厂的几个模式之后）。 */
export const DIY_PRESET_ORDER = 9;

const NEVER_SOURCE_PRESET_IDS: ReadonlySet<string> = new Set(['cordis']);

export function diyPresetDescriptionOf(sourceName: string): string {
  return `${DIY_PRESET_DESCRIPTION}（基于「${sourceName}」）`;
}

export function diyPresetFallbackDescriptionOf(
  description: string,
  sourceId: string,
  reason: string,
): string {
  const sourceName = presetSourceNameOf(sourceId);
  const generated = `（基于「${sourceName}」）`;
  if (description.endsWith(generated)) {
    return `${description.slice(0, -generated.length)}（基于${sourceName}；${reason}）`;
  }
  return `${description}（${reason}）`;
}

const JS_EXPRESSION_TAG = 'tag:yaml.org,2002:js';

/** 可以作为 DIY 来源的一个模式：它的声明、显示信息，以及这一份能不能派生。 */
export interface DiyPresetSourceRow {
  readonly id: string;
  readonly name: string | null;
  readonly description: string | null;
  readonly order: number | null;
  readonly usable: boolean;
}

/** 一个模式派生 DIY 时要用到的声明：名册上的显示信息，加上它注册的那份插件行。 */
export interface DiyPresetDeclaration {
  /** 模式 id，同时也是它在名册里的注册名。 */
  readonly id: string;
  /** 显示名，取自名册。 */
  readonly name?: string | undefined;
  /** 一句说明，取自名册。 */
  readonly description?: string | undefined;
  /** 菜单里的排序，取自名册。 */
  readonly order?: number | undefined;
  /** 这个模式注册的插件行；读不出来（模式坏了 / 没有声明）时不给。 */
  readonly plugins?: readonly unknown[] | undefined;
}

/** 这一轮 dsh 的模式无法派生时抛的错：带上哪一段锚点变了。 */
export class DiyPresetSourceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DiyPresetSourceError';
  }
}

type Row = Record<string, unknown>;

function isRow(value: unknown): value is Row {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function textOf(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

function orderOf(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function nameOf(sourceId: string): string {
  return `「${sourceId}」模式`;
}

function rowAt(value: unknown, at: string): Row {
  if (!isRow(value)) throw new DiyPresetSourceError(`${at} 不是插件配置`);
  return value;
}

function jsExpressionOf(text: string): { __jsExpr: string } {
  return { __jsExpr: text };
}

/**
 * 把一个模式注册进名册的那份声明读成插件行。
 *
 * 声明是 entry-list YAML，`!!js` 表达式（例如 plugin-manager 的 `disabled`）按 dsh 的形状还原成
 * `{ __jsExpr }`，再原样交回给 `register()`。
 * @param document `readDocument()` 交回的那份声明。
 */
export function presetPluginsOf(document: DshAgentPresetDocument): readonly unknown[] {
  let parsed: unknown;
  try {
    parsed = parse(document.content, {
      customTags: [{ tag: JS_EXPRESSION_TAG, resolve: (text: string) => jsExpressionOf(text) }],
    });
  } catch (error) {
    throw new DiyPresetSourceError(`${nameOf(document.agentPreset)}的声明读不出来：${String(error)}`);
  }
  if (!Array.isArray(parsed)) {
    throw new DiyPresetSourceError(`${nameOf(document.agentPreset)}的声明不是插件行列表`);
  }
  return parsed;
}

function sourcePluginsOf(source: DiyPresetDeclaration): readonly unknown[] {
  const plugins = source.plugins;
  if (!Array.isArray(plugins)) {
    throw new DiyPresetSourceError(`${nameOf(source.id)}没有 plugins 表，无法派生 DIY 模式`);
  }
  return plugins;
}

function clonedPluginsOf(source: DiyPresetDeclaration): Row[] {
  let cloned: unknown;
  try {
    cloned = structuredClone(sourcePluginsOf(source));
  } catch (error) {
    throw new DiyPresetSourceError(`无法复制${nameOf(source.id)}的配置：${String(error)}`);
  }
  const rows = Array.isArray(cloned) ? cloned : [];
  return rows.map((row, index) => {
    const parsed = rowAt(row, `${nameOf(source.id)}第 ${index + 1} 行`);
    if (typeof parsed.name !== 'string' || parsed.name === '') {
      throw new DiyPresetSourceError(`${nameOf(source.id)}第 ${index + 1} 行缺少插件名`);
    }
    return parsed;
  });
}

function takeRow(plugins: Row[], id: string, sourceId: string): Row {
  const index = plugins.findIndex((row) => row.id === id);
  if (index < 0) {
    throw new DiyPresetSourceError(`${nameOf(sourceId)}里没有 \`${id}\` 行 —— DIY 的差分锚点变了`);
  }
  return plugins.splice(index, 1)[0] as Row;
}

function usableOf(plugins: unknown): boolean {
  if (!Array.isArray(plugins)) return false;
  const ids = new Set<string>();
  for (const row of plugins) {
    if (!isRow(row) || typeof row.name !== 'string' || row.name === '') return false;
    if (typeof row.id !== 'string' || row.id === '') continue;
    if (ids.has(row.id)) return false;
    ids.add(row.id);
  }
  return ids.has('skill-filesystem') && ids.has('tool-skill');
}

function sourceOrder(left: DiyPresetSourceRow, right: DiyPresetSourceRow): number {
  if (left.order !== right.order) {
    if (left.order === null) return 1;
    if (right.order === null) return -1;
    return left.order - right.order;
  }
  return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
}

/**
 * 列出可以从哪些模式派生 DIY：只认名册上真注册了的那些，且带齐 `skill-filesystem` / `tool-skill` 两行的。
 * @param declarations 名册里的模式声明。
 */
export function diyPresetSourcesOf(
  declarations: Iterable<DiyPresetDeclaration>,
): readonly DiyPresetSourceRow[] {
  const seen = new Set<string>();
  const rows: DiyPresetSourceRow[] = [];
  for (const declaration of declarations) {
    const id = declaration.id;
    if (id === '' || id === DIY_PRESET_ID || seen.has(id)) continue;
    seen.add(id);
    rows.push({
      id,
      name: textOf(declaration.name),
      description: textOf(declaration.description),
      order: orderOf(declaration.order),
      usable: !NEVER_SOURCE_PRESET_IDS.has(id) && usableOf(declaration.plugins),
    });
  }
  return rows.sort(sourceOrder);
}

/**
 * 从用户选中模式的声明派生 `workbench-diy`。
 *
 * 差分只有三处：`skill-filesystem` 与 `tool-skill` 一起搬到末尾（前者加 `customSkillDirs` 指向工作台的
 * `skills/`）、末尾补 `tool-cordis`、`tool-plugin-manager` 打开（工作台只活在 profile 里）。
 * 其余行原样跟着来源模式走，所以 dsh 加工具 / 改 config 时不需要重新生成任何文件。
 * @param source 来源模式的声明（名册里它注册的那份插件行）。
 * @param skillsDir 工作台的 `skills/` 绝对路径。
 * @param sourceId 来源模式的 id，报错与说明里点名用。
 * @param sourceName 来源模式在菜单里的名字，写进 DIY 的说明。
 */
export function diyPresetFrom(
  source: DiyPresetDeclaration,
  skillsDir: string,
  sourceId: string = DIY_PRESET_SOURCE_DEFAULT,
  sourceName: string = sourceId,
): DshAgentPresetDefinition {
  const plugins = clonedPluginsOf(source);

  const skillFilesystem = takeRow(plugins, 'skill-filesystem', sourceId);
  const toolSkill = takeRow(plugins, 'tool-skill', sourceId);
  skillFilesystem.config = {
    ...(isRow(skillFilesystem.config) ? skillFilesystem.config : {}),
    customSkillDirs: [skillsDir],
  };

  const manager = plugins.find((row) => row.id === 'tool-plugin-manager');
  if (manager !== undefined) manager.disabled = false;

  if (!plugins.some((row) => row.id === 'tool-cordis')) {
    plugins.push({ id: 'tool-cordis', name: '@deepseek-ai/dsh-tool-cordis' });
  }
  plugins.push(skillFilesystem, toolSkill);

  const seen = new Set<string>();
  for (const row of plugins) {
    if (typeof row.id !== 'string' || row.id === '') continue;
    if (seen.has(row.id)) {
      throw new DiyPresetSourceError(`${nameOf(sourceId)}里出现重复的 id：${row.id}`);
    }
    seen.add(row.id);
  }

  return {
    id: DIY_PRESET_ID,
    name: DIY_PRESET_NAME,
    description: diyPresetDescriptionOf(sourceName),
    order: DIY_PRESET_ORDER,
    plugins: plugins as unknown as DshAgentPresetDefinition['plugins'],
  };
}
