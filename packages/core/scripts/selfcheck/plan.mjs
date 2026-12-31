export function planChecks(checks) {
  const providedBy = new Map();
  checks.forEach((check, index) => {
    for (const field of check.provides ?? []) {
      const owners = providedBy.get(field) ?? [];
      owners.push(index);
      providedBy.set(field, owners);
    }
  });

  const usable = new Set(checks.keys());
  const missingOf = new Map();
  let changed = true;
  while (changed) {
    changed = false;
    const available = new Set();
    for (const index of usable) {
      for (const field of checks[index].provides ?? []) available.add(field);
    }
    for (const index of [...usable]) {
      const own = new Set(checks[index].provides ?? []);
      const missing = (checks[index].needs ?? []).filter((field) => !own.has(field) && !available.has(field));
      if (missing.length > 0) {
        usable.delete(index);
        missingOf.set(index, missing);
        changed = true;
      }
    }
  }

  const indegree = new Map([...usable].map((index) => [index, 0]));
  const edges = new Map([...usable].map((index) => [index, new Set()]));
  for (const index of usable) {
    const own = new Set(checks[index].provides ?? []);
    for (const field of new Set(checks[index].needs ?? [])) {
      if (own.has(field)) continue;
      for (const provider of providedBy.get(field) ?? []) {
        if (!usable.has(provider) || provider === index) continue;
        if (!edges.get(provider).has(index)) {
          edges.get(provider).add(index);
          indegree.set(index, indegree.get(index) + 1);
        }
      }
    }
  }

  const ordered = [];
  const done = new Set();
  while (ordered.length < usable.size) {
    let next = -1;
    for (const index of [...usable].sort((a, b) => a - b)) {
      if (!done.has(index) && indegree.get(index) === 0) {
        next = index;
        break;
      }
    }
    if (next === -1) {
      for (const index of [...usable].sort((a, b) => a - b)) {
        if (!done.has(index)) ordered.push(checks[index]);
      }
      break;
    }
    done.add(next);
    ordered.push(checks[next]);
    for (const target of edges.get(next)) indegree.set(target, indegree.get(target) - 1);
  }

  const blocked = [...missingOf.entries()]
    .sort(([left], [right]) => left - right)
    .map(([index, missing]) => ({ check: checks[index], missing }));
  return { ordered, blocked };
}
