import { now } from '@dsh-workbench/shared/host-internal/runtime';
import type {
  DshAgentPresetRegistry,
  DshAgentPresetRow,
  DshHostContext,
} from '@dsh-workbench/shared/host-internal/base';
import type { DiyPresetDeclaration } from '@dsh-workbench/shared/host-internal/diy';
import { diyPresetSourcesOf, presetPluginsOf } from '@dsh-workbench/shared/host-internal/diy';
import { DIY_PRESET_ID } from '@dsh-workbench/shared/contract/protocol/diy';

export const DIY_UPGRADE_COMMAND = 'npm i -g @deepseek-ai/dsh@latest';

export interface DiyPresetVerdict {
  readonly ok: boolean;
  readonly rows: readonly string[];
  readonly detail: string;
  readonly noBaseMode?: boolean;
}

export function brokenRowsOf(detail: string): readonly string[] {
  const rows: string[] = [];
  for (const line of String(detail ?? '').split('\n')) {
    const text = line.trim();
    if (text === '') continue;
    const at = text.indexOf(' (');
    rows.push(at < 0 ? text : text.slice(0, at));
  }
  return rows;
}

export function diyPresetVerdictOf(presets: readonly DshAgentPresetRow[]): DiyPresetVerdict | undefined {
  if (!Array.isArray(presets) || presets.length === 0) return undefined;
  const mine = presets.find((row) => row?.id === DIY_PRESET_ID);
  if (mine === undefined) return { ok: false, rows: [], detail: `preset 名单里没有 ${DIY_PRESET_ID}` };
  const broken = typeof mine.broken === 'string' ? mine.broken.trim() : '';
  if (broken === '') return { ok: true, rows: [], detail: '' };
  return { ok: false, rows: brokenRowsOf(broken), detail: broken };
}

async function noUsableBaseOf(
  registry: DshAgentPresetRegistry,
  logger?: { warn?(message: string): void },
): Promise<boolean | undefined> {
  if (typeof registry.remoteExportList !== 'function') return undefined;
  try {
    const roster = await registry.remoteExportList();
    const declarations: DiyPresetDeclaration[] = [];
    for (const row of roster.presets) {
      if (row.broken !== undefined || row.id === DIY_PRESET_ID) continue;
      try {
        const document = await registry.readDocument(row.id);
        declarations.push({
          id: row.id,
          name: row.name,
          description: row.description,
          plugins: presetPluginsOf(document),
        });
      } catch (error) {
        logger?.warn?.(`[dsh-workbench] 启动检查读模式「${row.id}」声明失败：${String(error)}`);
        continue;
      }
    }
    return !diyPresetSourcesOf(declarations).some((source) => source.usable);
  } catch (error) {
    logger?.warn?.(`[dsh-workbench] 启动检查读官方可派模式名册失败：${String(error)}`);
    return undefined;
  }
}

export function createDiyPresetProbe(
  ctx: DshHostContext,
  options: { deadlineMs?: number; everyMs?: number } = {},
): () => Promise<DiyPresetVerdict | undefined> {
  const deadlineMs = options.deadlineMs ?? 15_000;
  const everyMs = options.everyMs ?? 400;
  return async () => {
    const registry = ctx.get('agentPresets') as DshAgentPresetRegistry | undefined;
    if (registry === undefined || typeof registry.list !== 'function') return undefined;
    const until = now() + deadlineMs;
    for (;;) {
      const rows = await registry.list().catch(() => undefined);
      if (rows === undefined) return undefined;
      const verdict = diyPresetVerdictOf(rows);
      if (verdict !== undefined) {
        if (!verdict.ok && verdict.rows.length === 0 && (await noUsableBaseOf(registry, ctx.logger)) === true) {
          return {
            ...verdict,
            detail: `官方当前没有已启用且可用的会话模式，无法派生 ${DIY_PRESET_ID}`,
            noBaseMode: true,
          };
        }
        return verdict;
      }
      if (now() >= until) return undefined;
      await new Promise((resolve) => setTimeout(resolve, everyMs));
    }
  };
}
