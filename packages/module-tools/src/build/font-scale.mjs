import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import postcss from 'postcss';
import { posixRelativeOf } from '../support/files.mjs';

const SHELL_FONT_TOKEN = /^--wb-font-[a-z0-9-]+$/;
const SHELL_FONT_PX = /^\s*([0-9]+(?:\.[0-9]+)?)px\s*$/;

function shellFontSizesIn(text) {
  const sizes = [];
  postcss.parse(text).walkDecls((decl) => {
    if (!SHELL_FONT_TOKEN.test(decl.prop)) return;
    const hit = SHELL_FONT_PX.exec(decl.value);
    if (hit !== null) sizes.push(Number(hit[1]));
  });
  return sizes;
}

export function shellFontScaleIn(files) {
  const sizes = new Set();
  for (const file of files) {
    if (!existsSync(file)) continue;
    for (const size of shellFontSizesIn(readFileSync(file, 'utf8'))) sizes.add(size);
  }
  return sizes;
}

const TOKEN_FONT_SIZE = /([0-9]*\.?[0-9]+)(px|rem)/g;

export function tokenFontSizesIn(source) {
  const sizes = new Set();
  if (source === null || source === undefined) return sizes;
  for (const entry of source.entries ?? []) {
    if (!entry.name.includes('font-size')) continue;
    for (const value of [entry.values?.light, entry.values?.dark]) {
      if (typeof value !== 'string') continue;
      for (const hit of value.matchAll(TOKEN_FONT_SIZE)) {
        const number = Number(hit[1]);
        sizes.add(hit[2] === 'rem' ? number * 16 : number);
      }
    }
  }
  return sizes;
}

export function fontScaleOf(shellTokenFiles = [], dshTokens = null) {
  return new Set([...shellFontScaleIn(shellTokenFiles), ...tokenFontSizesIn(dshTokens)]);
}

const CSS_FONT_PROPERTY = new Set(['font-size', 'font']);
const CSS_FONT_SIZE = /(?:^|[;{\s])font-size\s*:\s*([^;{}]+)/g;
const CSS_FONT_SHORTHAND = /(?:^|[;{\s])font\s*:\s*([^;{}]+)/g;
const JS_FONT_SIZE = /\bfontSize\s*[:=]\s*\{?\s*(['"]?)([^,}'"\n]+)\1\s*\}?/g;
const FONT_TOKEN_REF = /var\(\s*(--[a-z0-9-]*font[a-z0-9-]*)/g;

const FONT_FAMILY_TOKEN = /font-(?:family|mono)/;
const NUMERIC_VALUE = /^([0-9]*\.?[0-9]+)(px|rem|em|%)?$/;

function cssFontDeclsIn(text) {
  const found = [];
  postcss.parse(text).walkDecls((decl) => {
    if (!CSS_FONT_PROPERTY.has(decl.prop)) return;
    const important = decl.important ? ' !important' : '';
    found.push({
      value: decl.value,
      decl: `${decl.prop}: ${decl.value}${important}`,
      line: decl.source?.start?.line ?? 1,
    });
  });
  return found;
}

function lineFontDeclsIn(text) {
  const found = [];
  text.split('\n').forEach((line, at) => {
    for (const hit of line.matchAll(CSS_FONT_SIZE)) found.push({ value: hit[1], decl: hit[0], line: at + 1 });
    for (const hit of line.matchAll(CSS_FONT_SHORTHAND)) found.push({ value: hit[1], decl: hit[0], line: at + 1 });
    for (const hit of line.matchAll(JS_FONT_SIZE)) found.push({ value: hit[2], decl: hit[0], line: at + 1 });
  });
  return found;
}

function sizeTokenRefs(value) {
  const names = [];
  for (const hit of value.matchAll(FONT_TOKEN_REF)) {
    if (!FONT_FAMILY_TOKEN.test(hit[1])) names.push(hit[1]);
  }
  return names;
}

export function classifyFontValue(value) {
  const raw = String(value).trim();
  const refs = sizeTokenRefs(raw);
  if (refs.length > 0) return { kind: 'ref', refs };
  const first = (raw.split(/\s+/)[0] ?? '').replace(/\/.*$/, '');
  const hit = NUMERIC_VALUE.exec(first);
  if (hit === null) return { kind: 'keyword', value: first };
  const unit = hit[2] ?? 'px';
  if (unit === 'em' || unit === '%') return { kind: 'relative', value: first };
  const px = unit === 'rem' ? Number(hit[1]) * 16 : Number(hit[1]);
  return { kind: 'size', px, value: first };
}

function isTestSource(file) {
  return /(^|[\\/])__tests__[\\/]/.test(file) || /\.test\.[cm]?tsx?$/.test(file);
}

function walk(dir, acc = []) {
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return acc;
  }
  for (const entry of entries) {
    if (entry === 'node_modules' || entry === 'dist') continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, acc);
    else if (/\.(css|ts|tsx)$/.test(full)) acc.push(full);
  }
  return acc;
}

export function auditFontSizes({ roots, scale }) {
  const refs = [];
  const offScale = [];
  const onScale = [];
  const relativeSizes = [];
  const refFiles = new Set();
  const litFiles = new Set();
  for (const root of roots) {
    for (const file of walk(root.dir)) {
      const isCss = /\.css$/.test(file);
      if (!isCss && isTestSource(file)) continue;
      let text;
      try {
        text = readFileSync(file, 'utf8');
      } catch {
        continue;
      }
      const rel = posixRelativeOf(root.dir, file);
      const values = isCss ? cssFontDeclsIn(text) : lineFontDeclsIn(text);
      for (const one of values) {
        const verdict = classifyFontValue(one.value);
        if (verdict.kind === 'keyword') continue;
        const where = {
          pkg: root.label,
          file: rel,
          line: one.line,
          decl: one.decl.replace(/^[;{\s]+/, '').trim().slice(0, 56),
        };
        if (verdict.kind === 'ref') {
          refFiles.add(`${root.label}:${rel}`);
          refs.push(where);
          continue;
        }
        litFiles.add(`${root.label}:${rel}`);
        if (verdict.kind === 'relative') {
          relativeSizes.push({ ...where, px: verdict.value });
        } else if (scale.has(verdict.px)) {
          onScale.push({ ...where, px: verdict.px });
        } else {
          offScale.push({ ...where, px: verdict.px });
        }
      }
    }
  }
  return { refs, offScale, onScale, relative: relativeSizes, refFiles, litFiles };
}

const formatSize = (value) => String(value);

const DETAIL_LIMIT = 12;

function detailOf(hit, verdict) {
  const head = `${hit.pkg}: ${hit.file}:${hit.line} ${hit.decl}`;
  return verdict === 'off'
    ? `· ${head} —— ${formatSize(hit.px)} 不在刻度上（刻度外）`
    : `· ${head} —— ${formatSize(hit.px)} 在刻度上，可收进令牌（但不是错）`;
}

export function fontScaleNotes(report, scale, { doc, dshMissing = false }) {
  const sizes = [...scale].sort((a, b) => a - b).map(formatSize).join(' / ');
  const source = dshMissing
    ? '工作台 --wb-font-* 的定义（dsh 主题未读取到，--dsw-font-* 未纳入）'
    : '工作台 --wb-font-* 与 dsh --dsw-font-* 的定义';
  const head =
    `字号口径（提醒级，不计入未通过）：刻度 ${sizes}（从 ${source}读取，` +
    `出处见 ${doc}）；引用令牌 ${report.refs.length} 处 / ${report.refFiles.size} 文件（合规，不列）；` +
    `刻度外字面值 ${report.offScale.length} 处 / ${report.litFiles.size} 文件；` +
    `刻度上字面值 ${report.onScale.length} 处；相对单位（em/%）无法判定 ${report.relative.length} 处`;
  const all = [
    ...report.offScale.map((hit) => detailOf(hit, 'off')),
    ...report.onScale.map((hit) => detailOf(hit, 'on')),
  ];
  if (all.length === 0) {
    return [`${head} —— 面板字号全部使用令牌，没有一处刻度外的字面值`];
  }
  const notes = [head, ...all.slice(0, DETAIL_LIMIT)];
  if (all.length > DETAIL_LIMIT) {
    notes.push(
      `…另有 ${all.length - DETAIL_LIMIT} 处（刻度外 ${report.offScale.length} / 刻度上 ${report.onScale.length}）` +
        `未列出（这里最多列 ${DETAIL_LIMIT} 行）；口径与出处见 ${doc}`,
    );
  }
  return notes;
}
