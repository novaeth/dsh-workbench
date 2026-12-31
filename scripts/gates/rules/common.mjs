import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { reachableFrom, scanImports } from '../lib.mjs';

export function isSharedHostSpec(spec) {
  return spec === '@dsh-workbench/shared/host' || spec === '@dsh-workbench/shared/host-internal' || spec.startsWith('@dsh-workbench/shared/host-internal/');
}

export function finding(file, line, text, fix) {
  return { file, line, text, fix };
}

export function inProbe(files, run) {
  const tmp = mkdtempSync(join(tmpdir(), 'dsh-gate-'));
  try {
    const at = (rel) => join(tmp, rel);
    for (const [rel, text] of Object.entries(files)) {
      mkdirSync(dirname(at(rel)), { recursive: true });
      writeFileSync(at(rel), text);
    }
    return run({ tmp, at });
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

export function pass(note = '') {
  return { status: 'pass', findings: [], note };
}

export function fail(findings, note = '') {
  return { status: 'fail', findings, note };
}

export function verdictOf(findings, okText) {
  return findings.length === 0 ? pass(okText) : fail(findings);
}

export function graphProbeOf(files, check) {
  return inProbe(files, ({ tmp }) => {
    const root = join(tmp, 'src');
    const entry = join(tmp, Object.keys(files)[0]);
    return check(reachableFrom(entry, root, { valuesOnly: true }), root);
  });
}

export function tempImportTest(rel, source, pattern) {
  const tmp = mkdtempSync(join(tmpdir(), 'dsh-gate-import-'));
  try {
    const file = join(tmp, rel);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, source);
    return scanImports([file], tmp, (spec) => pattern.test(spec), () => 'x', 'fix').length === 1;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

export function withGate(run, selfTest) {
  return { run, selfTest };
}

