export function verdictOf(input) {
  const runtimeVersion = String(input.runtimeVersion ?? '').trim();
  const layer = input.layer ?? [];
  const runtime = input.runtime;
  const mismatches = [];
  const unavailable = [];
  let foreign = 0;
  for (const entry of layer) {
    if (runtime === undefined) continue;
    const expected = runtime.get(entry.name);
    if (expected === undefined) {
      foreign += 1;
      continue;
    }
    if (entry.version === runtimeVersion && expected === runtimeVersion) continue;
    if (expected !== runtimeVersion) {
      unavailable.push({ ...entry, runtime: expected });
      continue;
    }
    mismatches.push(entry);
  }
  return {
    runtimeVersion,
    layerCount: layer.length,
    mismatchCount: mismatches.length,
    mismatches,
    unavailableCount: unavailable.length,
    unavailable,
    foreignCount: foreign,
  };
}

function sampleOf(entries, limit = 5) {
  return entries.slice(0, limit).map((entry) => `${entry.name}@${entry.version}`);
}

export function summaryOf(verdict) {
  return {
    runtimeVersion: verdict.runtimeVersion,
    runtimeKnown: verdict.runtimeKnown,
    layerCount: verdict.layerCount,
    mismatchCount: verdict.mismatchCount,
    mismatchSample: sampleOf(verdict.mismatches),
    mismatchVersions: [...new Set(verdict.mismatches.map((entry) => entry.version))].sort(),
    unavailableCount: verdict.unavailableCount,
    unavailableSample: sampleOf(verdict.unavailable),
    foreignCount: verdict.foreignCount,
  };
}

export function exitCodeOf(verdict) {
  return verdict.mismatchCount === 0 ? 0 : 1;
}
