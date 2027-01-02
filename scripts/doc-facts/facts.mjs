import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { ROOT } from './lib.mjs';
import { workspacePackages } from '../lib/gate-packages.mjs';

export { workspacePackages };
import { GATE_STEPS } from '../gate/steps.mjs';

export function gateSteps() {
  return GATE_STEPS.map((step) => ({ name: step.name, arg: (step.args ?? []).join(' ') }));
}

export async function coreArchRules() {
  const url = pathToFileURL(join(ROOT, 'packages/core/arch.config.mjs')).href;
  const config = (await import(url)).default;
  const rules = config.overrides?.customRules ?? [];
  const seen = new Set();
  const out = [];
  for (const rule of rules) {
    if (typeof rule.id !== 'string' || !/^S\d+$/.test(rule.id)) continue;
    if (seen.has(rule.id)) continue;
    seen.add(rule.id);
    out.push({ id: rule.id, title: rule.title });
  }
  return out.sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)));
}

export function sharedExports() {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'packages/shared/package.json'), 'utf8'));
  return Object.keys(pkg.exports ?? {}).filter((key) => key !== './package.json');
}
