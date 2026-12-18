import type { Need, NeedKind } from '../needs.js';
import type { PluginPlanStep, ProvisionProblem } from '../plugin-source.js';

/**
 * 一条 need 探出来的样子：状态、给人看的一句、以及能照做的修法。
 */
export interface NeedState {
  readonly id: string;
  readonly kind: NeedKind;
  readonly name: string;
  readonly status: 'ok' | 'missing' | 'outdated' | 'unsatisfied' | 'unchecked';
  /** 可选依赖：缺了只提示，不参与「模块能不能用」的判定。 */
  readonly required?: boolean;
  readonly detail: string;
  readonly command?: string;
  readonly steps?: readonly PluginPlanStep[];
  readonly missing?: readonly string[];
  readonly installed?: string;
  readonly latest?: string;
  readonly provision?: 'ready' | ProvisionProblem;
  /** 这条命令由发布产物装；市场据此把它当可更新的依赖（没有 shell 命令也能更新）。 */
  readonly release?: true;
}

/**
 * 一个单元的能力结论：unit 一级只做汇总，缺什么逐条看 needs。
 */
export interface UnitCapability {
  readonly unit: string;
  readonly status: 'ok' | 'degraded' | 'missing' | 'outdated' | 'unchecked' | 'unsupported' | 'failed';
  readonly needs: readonly NeedState[];
  readonly detail?: string;
  readonly released?: boolean;
}

/**
 * 探一个单元的输入：单元 id 加它声明的 need 列表。
 */
export interface NeedProbeInput {
  readonly unit: string;
  readonly needs: readonly Need[];
}

export function depOnlyOutdated(capability: UnitCapability): boolean {
  if (capability.status !== 'outdated') return false;
  return capability.needs.every(
    (need) =>
      need.required === false ||
      need.status === 'ok' ||
      (need.status === 'outdated' && (need.missing ?? []).length === 0),
  );
}
