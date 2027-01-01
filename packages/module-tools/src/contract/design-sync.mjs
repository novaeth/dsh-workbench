import { messageOf } from '@dsh-workbench/shared/host-internal/guards';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { README_SOURCE_FILE } from '@dsh-workbench/shared/host-internal/plugin';
import { readDeclaration } from '@dsh-workbench/shared/host-internal/unit';
import { cardTitleFromMessages } from '../support/messages.mjs';
import {
  DEVELOPING_FILE,
  END_MARK,
  START_MARK,
  designWarningsOf,
  emptyCells,
  manifestTitleOf,
  regionOf,
  renderDesign,
  renderUserReadme,
  userCopyProblemsOf,
  userSourceSkeleton,
} from './design-docs.mjs';
import { DESIGN_FILE, readDesignRecord } from './design-record.mjs';

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

export function sitesOf(root) {
  const read = declarationReadOf(root);
  if (read === undefined || read.problems.length > 0) return undefined;
  return read.manifest?.host.sites;
}

function declarationReadOf(root) {
  const manifest = manifestOf(root);
  const raw = manifest?.dsh?.workbench;
  return raw === undefined ? undefined : readDeclaration(text(manifest?.name), raw);
}

export function manifestOf(root) {
  try {
    return JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  } catch {
    return {};
  }
}

function cardTitleOf(root, manifest) {
  const unit = text(manifest?.dsh?.workbench?.unit);
  return unit === '' ? undefined : cardTitleFromMessages(root, unit);
}

export function writeDesign(root, value) {
  writeFileSync(join(root, DESIGN_FILE), `${JSON.stringify(value, null, 2)}\n`);
}

export function readUserSourceRecord(root) {
  const file = join(root, README_SOURCE_FILE);
  if (!existsSync(file)) return { ok: true, value: undefined };
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    return { ok: true, value: typeof parsed === 'object' && parsed !== null ? parsed : undefined };
  } catch (error) {
    return { ok: false, problem: messageOf(error) };
  }
}

export function writeUserSource(root, value) {
  writeFileSync(join(root, README_SOURCE_FILE), `${JSON.stringify(value, null, 2)}\n`);
}

export function userSourceOf(root, manifest, design) {
  return userSourceSkeleton(manifest, design, cardTitleOf(root, manifest));
}

export function applyToDeveloping(root, markdown) {
  const file = join(root, DEVELOPING_FILE);
  const block = `${START_MARK}\n${markdown}\n${END_MARK}`;
  if (!existsSync(file)) {
    writeFileSync(file, `# ${text(manifestOf(root).name) || '模块'} · 作者文档\n\n${block}\n`);
    return 'created';
  }
  const text0 = readFileSync(file, 'utf8');
  const at = regionOf(text0);
  if (at !== undefined) {
    const next = `${text0.slice(0, at.start)}${block}${text0.slice(at.end + END_MARK.length)}`;
    if (next === text0) return 'same';
    writeFileSync(file, next);
    return 'updated';
  }
  const heading = text0.indexOf('## 需求底稿');
  const insertAt = (() => {
    if (heading === -1) return text0.length;
    const after = text0.indexOf('\n## ', heading + 1);
    return after === -1 ? text0.length : after + 1;
  })();
  const before = text0.slice(0, insertAt).replace(/\s*$/, '');
  const after = text0.slice(insertAt);
  writeFileSync(file, `${before}\n\n${block}\n${after === '' ? '' : `\n${after}`}`);
  return 'inserted';
}

export function writeUserReadme(root, source) {
  const file = join(root, 'README.md');
  const next = renderUserReadme(source);
  const before = existsSync(file) ? readFileSync(file, 'utf8') : '';
  if (before === next) return 'same';
  writeFileSync(file, next);
  return before === '' ? 'created' : 'updated';
}

export function syncDesignDocs(root) {
  const design = readDesignRecord(root);
  if (!design.ok) return { ok: false, problem: `${DESIGN_FILE} 不是合法 JSON：${design.problem}` };
  if (design.value === undefined) return { ok: false, problem: `没有 ${DESIGN_FILE} —— 请先运行 dsh-wb-module design init` };
  const developing = applyToDeveloping(root, renderDesign(design.value, sitesOf(root)));
  const source = readUserSourceRecord(root);
  if (!source.ok) return { ok: false, problem: `${README_SOURCE_FILE} 不是合法 JSON：${source.problem}` };
  const readme = source.value === undefined ? 'skipped' : writeUserReadme(root, source.value);
  return { ok: true, developing, readme };
}

export function designCheckOf(root) {
  const design = readDesignRecord(root);
  if (!design.ok) return { state: 'bad-design', problem: design.problem };
  if (design.value === undefined) return { state: 'missing-design' };
  const record = design.value;
  const sites = sitesOf(root);
  const manifest = manifestOf(root);
  const cardTitle = cardTitleOf(root, manifest);
  const expectedTitle = text(cardTitle?.zh) || manifestTitleOf(manifest);
  const cells = emptyCells(record, sites);
  const declaration = declarationReadOf(root);
  if (declaration !== undefined && declaration.problems.length > 0) {
    cells.unshift(`清单 dsh.workbench（${declaration.problems[0]}）`);
  }
  const warnings = designWarningsOf(record);
  const rows = (key) => (Array.isArray(record[key]) ? record[key].length : 0);
  const acceptance = Array.isArray(record.acceptance) ? record.acceptance : [];
  const accepted = acceptance.filter((one) => one?.checked === true).length;
  const developing = existsSync(join(root, DEVELOPING_FILE)) ? readFileSync(join(root, DEVELOPING_FILE), 'utf8') : '';
  const at = regionOf(developing);
  const fresh = at === undefined ? false : developing.slice(at.start, at.end) === `${START_MARK}\n${renderDesign(record, sites)}\n`;
  const source = readUserSourceRecord(root);
  if (!source.ok) return { state: 'bad-source', problem: source.problem };
  const copyProblems = userCopyProblemsOf(source.value, record, manifest, { expectedTitle });
  const user = existsSync(join(root, 'README.md')) ? readFileSync(join(root, 'README.md'), 'utf8') : '';
  const userFresh = source.value !== undefined && user === renderUserReadme(source.value);
  return {
    state: 'checked',
    developing,
    fresh,
    warnings,
    cells,
    copyProblems,
    userFresh,
    counts: {
      panel: rows('panel'),
      config: rows('config'),
      capabilities: rows('capabilities'),
      linkage: rows('linkage'),
      accepted,
      acceptance: acceptance.length,
    },
  };
}
