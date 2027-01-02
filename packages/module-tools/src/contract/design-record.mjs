import { DESIGN_FILE } from '@dsh-workbench/shared/contract/readme';
import { readJsonAttempt } from '@dsh-workbench/shared/host-internal/runtime';
import { messageOf, text } from '@dsh-workbench/shared/host-internal/guards';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { envelopePathOf, recipeProblemOf, resolveRecipeOf } from '@dsh-workbench/shared/host-internal/data';

export { DESIGN_FILE };

export function readDesignRecord(root) {
  const file = join(root, DESIGN_FILE);
  if (!existsSync(file)) return { ok: true, value: undefined };
  const attempt = readJsonAttempt(file);
  return attempt.ok ? { ok: true, value: attempt.value } : { ok: false, problem: messageOf(attempt.error) };
}

function entriesOf(design, listKey, singleKey) {
  const list = design?.[listKey];
  if (Array.isArray(list) && list.length > 0) return list;
  const one = design?.[singleKey];
  return one === undefined || one === null || typeof one !== 'object' ? [] : [one];
}

export function readsOf(design) {
  return entriesOf(design, 'reads', 'datasource');
}

export function writesOf(design) {
  return entriesOf(design, 'writes', 'write');
}

export function resolvedForDesign(recipe, sites) {
  const got = resolveRecipeOf(recipe, sites);
  return got.ok ? { recipe: got.value } : { problem: got.problem.message };
}

function envelopeOfDesign(recipe, sites) {
  if (recipe.envelope === false) return false;
  if (recipe.envelope !== undefined) return recipe.envelope;
  if (sites === undefined) return undefined;
  const site = text(recipe.site);
  return site === '' ? undefined : sites?.[site]?.envelope;
}

export function recipeCellProblemsOf(label, recipe, sites, calls) {
  if (recipe === undefined || recipe === null) return [];
  const resolved = resolvedForDesign(recipe, sites);
  if (resolved.problem !== undefined) return [`${label}.recipe（${resolved.problem}）`];
  const problem = recipeProblemOf(resolved.recipe);
  if (problem !== undefined) return [`${label}.recipe（${problem}）`];
  const cells = [];
  if (recipe.envelope !== undefined) {
    const own = envelopePathOf(undefined, recipe.envelope);
    if (!own.ok) cells.push(`${label}.recipe.envelope（${own.problem}）`);
  }
  const envelope = envelopeOfDesign(recipe, sites);
  if ((resolved.recipe.response?.kind ?? 'json') === 'json') {
    const got = envelopePathOf(resolved.recipe.response?.path, envelope);
    if (!got.ok) cells.push(`${label}.recipe.response.path（${got.problem}）`);
  }
  if (calls !== undefined && calls !== null) {
    for (const [name, call] of Object.entries(calls)) {
      if ((call?.response?.kind ?? 'json') !== 'json') continue;
      const got = envelopePathOf(call?.response?.path, envelope);
      if (!got.ok) cells.push(`${label}.calls.${name}.response.path（${got.problem}）`);
    }
  }
  return cells;
}
