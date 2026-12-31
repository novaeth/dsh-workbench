import { testsLiveInFolders } from '../../arch/rules/tests-in-folders.mjs';
import { kernelRules } from '../../../packages/core/arch/rules/kernel.mjs';
import { unitRules } from '../../../packages/core/arch/rules/units.mjs';
import { singleSourceRules } from '../../../packages/core/arch/rules/single-source.mjs';
import { serviceRules } from '../../../packages/shared/arch/rules/services.mjs';
import { singleSourceRules as toolchainRules } from '../../../packages/module-tools/arch/rules/single-source.mjs';
import { MODULE_RULES } from '../../../packages/module-tools/src/arch.mjs';
import { finding, verdictOf, withGate } from './common.mjs';

export function ruleIdFindings(groups) {
  const seen = new Map();
  const out = [];
  for (const [group, rules] of Object.entries(groups)) {
    for (const rule of rules) {
      const previous = seen.get(rule.id);
      if (previous !== undefined) {
        out.push(
          finding(
            'scripts/gates/target.mjs',
            1,
            `规则 ID ${rule.id} 同时用于 ${previous.group}「${previous.title}」与 ${group}「${rule.title}」`,
            '给其中一套方言换号段；ID 是全局命名空间',
          ),
        );
        continue;
      }
      seen.set(rule.id, { group, title: rule.title });
    }
  }
  return out;
}

export const ruleIdGates = {
  'ARCH-IDs': withGate(() => {
      const findings = ruleIdFindings({
        'core/kernel': kernelRules,
        'core/units': unitRules,
        'core/single-source': singleSourceRules,
        'shared/services': serviceRules,
        'shared/tests-in-folders': [testsLiveInFolders],
        'module-tools': MODULE_RULES,
        'module-tools/single-source': toolchainRules,
      });
      return verdictOf(findings, 'core / shared / module-tools 的规则 ID 没有重号');
    }, () => {
      const clean = ruleIdFindings({
        a: [{ id: 'S1', title: 'A' }],
        b: [{ id: 'S2', title: 'B' }],
      });
      const duplicate = ruleIdFindings({
        a: [{ id: 'S1', title: 'A' }],
        b: [{ id: 'S1', title: 'B' }],
      });
      return clean.length === 0 && duplicate.length === 1;
    }),
};

