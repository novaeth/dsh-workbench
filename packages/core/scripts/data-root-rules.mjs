import { readPatchDocument } from '@dsh-workbench/shared/host-internal/patch';

export const DATA_ROOT_IDS = new Set(['session-persistence-jsonl', 'storage-json', 'attachment-local']);
export const OWN_ROOT = /DSH_WORKBENCH_HOME|dshHomePath\(\s*['"]workbench/;

export const STALE_SANDBOX =
  /workspaceRoot: !!js (?:process\.env\.DSH_WORKBENCH_HOME \?\? )?dshHomePath\(\s*['"]workbench['"]\)/;

function sessionIdsOf(entry) {
  return Array.isArray(entry?.sessionIds) ? entry.sessionIds : [];
}

function unionList(left, right) {
  return [...new Set([...(Array.isArray(left) ? left : []), ...(Array.isArray(right) ? right : [])])];
}

function orderedIds(global, table) {
  const seen = new Set();
  const ids = [];
  for (const id of Array.isArray(global?.workspaceIds) ? global.workspaceIds : []) {
    if (table[id] === undefined || seen.has(id)) continue;
    ids.push(id);
    seen.add(id);
  }
  for (const id of Object.keys(table)) {
    if (seen.has(id)) continue;
    ids.push(id);
    seen.add(id);
  }
  return ids;
}

export function inspectionOf(patchText) {
  const read = readPatchDocument(patchText);
  if (!read.ok) {
    return { broken: true, reason: read.reason, ours: [], custom: [], sandbox: [] };
  }
  const blocks = read.document.blocks();
  const legacy = blocks.filter((block) => DATA_ROOT_IDS.has(block.id));
  const sandbox = blocks.filter((block) => block.id === 'sandbox-policy' && STALE_SANDBOX.test(block.body));
  return {
    broken: false,
    reason: null,
    ours: legacy.filter((block) => OWN_ROOT.test(block.body)),
    custom: legacy.filter((block) => !OWN_ROOT.test(block.body)),
    sandbox,
  };
}

export function patchIdsOf(patchText) {
  const read = readPatchDocument(patchText);
  return read.ok ? read.document.blocks().map((block) => block.id) : [];
}

export function stripIsolationHeader(text, blockStart) {
  const lines = text.split('\n');
  let marker = -1;
  for (let i = blockStart - 1; i >= 0; i -= 1) {
    const line = lines[i] ?? '';
    if (/^#.*会话\s*\/\s*存储隔离层/.test(line)) {
      marker = i;
      break;
    }
    if (line.trim() !== '' && !line.startsWith('#')) break;
  }
  if (marker === -1) return text;
  lines.splice(marker, blockStart - marker);
  return lines.join('\n');
}

export function withoutBlocksOf(text, predicate) {
  const read = readPatchDocument(text);
  if (!read.ok) return { ok: false, reason: read.reason, text };
  const keys = new Set(read.document.blocks().filter(predicate).map((block) => block.key));
  return { ok: true, reason: null, text: read.document.withoutBlocks(keys) };
}

export function repairOrderOf(workspace) {
  if (workspace?.unit?.name !== 'workspace') return null;
  const table = workspace.tables?.workspaces ?? {};
  const global = workspace.global ?? {};
  if (global.pendingMutation !== undefined) return null;
  const before = Array.isArray(global.workspaceIds) ? global.workspaceIds : [];
  const seen = new Set();
  const order = [];
  for (const id of before) {
    if (table[id] === undefined || seen.has(id)) continue;
    order.push(id);
    seen.add(id);
  }
  if (global.initialized === true) {
    for (const id of Object.keys(table)) {
      if (seen.has(id)) continue;
      order.push(id);
      seen.add(id);
    }
  }
  if (order.length === before.length && order.every((id, index) => id === before[index])) return null;
  return order;
}

export function mergeWorkspaceDecisionOf(source, target, newIdOf) {
  const sourceTable = source.tables?.workspaces ?? {};
  const targetTable = {};
  for (const [id, entry] of Object.entries(target.tables?.workspaces ?? {})) {
    targetTable[id] = {
      ...entry,
      ...(Array.isArray(entry?.sessionIds) ? { sessionIds: [...entry.sessionIds] } : {}),
    };
  }
  const sourceGlobal = source.global ?? {};
  const targetGlobal = target.global ?? {};
  if (targetGlobal.pendingMutation !== undefined) return { aborted: true };
  const idByPath = new Map();
  const accounted = new Map();
  for (const [id, entry] of Object.entries(targetTable)) {
    if (typeof entry?.path === 'string') idByPath.set(entry.path, id);
    for (const sessionId of sessionIdsOf(entry)) {
      if (!accounted.has(sessionId)) accounted.set(sessionId, id);
    }
  }
  const order = orderedIds(targetGlobal, targetTable);
  const idMap = new Map();
  let added = 0;
  for (const sourceId of orderedIds(sourceGlobal, sourceTable)) {
    const entry = sourceTable[sourceId];
    if (typeof entry?.path !== 'string') continue;
    const hitId = idByPath.get(entry.path);
    if (hitId !== undefined) {
      const hit = targetTable[hitId];
      const incoming = sessionIdsOf(entry).filter((sessionId) => {
        const holder = accounted.get(sessionId);
        return holder === undefined || holder === hitId;
      });
      hit.sessionIds = unionList(sessionIdsOf(hit), incoming);
      for (const sessionId of hit.sessionIds) {
        if (!accounted.has(sessionId)) accounted.set(sessionId, hitId);
      }
      if (typeof entry.updatedAt === 'string' && (typeof hit.updatedAt !== 'string' || entry.updatedAt > hit.updatedAt)) {
        hit.updatedAt = entry.updatedAt;
      }
      idMap.set(sourceId, hitId);
      continue;
    }
    let newId = sourceId;
    if (targetTable[newId] !== undefined) {
      if (typeof newIdOf !== 'function') throw new Error('mergeWorkspaceDecisionOf 需要 newIdOf 生成新 id');
      newId = newIdOf();
    }
    const sessionIds = [];
    for (const sessionId of sessionIdsOf(entry)) {
      if (accounted.has(sessionId)) continue;
      accounted.set(sessionId, newId);
      sessionIds.push(sessionId);
    }
    targetTable[newId] = { ...entry, sessionIds };
    idByPath.set(entry.path, newId);
    order.push(newId);
    added += 1;
  }
  const preferred = targetGlobal.defaultWorkspaceId;
  const fromSource = idMap.get(sourceGlobal.defaultWorkspaceId) ?? sourceGlobal.defaultWorkspaceId;
  const defaultWorkspaceId =
    typeof preferred === 'string' && targetTable[preferred] !== undefined
      ? preferred
      : typeof fromSource === 'string' && targetTable[fromSource] !== undefined
        ? fromSource
        : undefined;
  const archived = unionList(targetGlobal.archivedSessionIds, sourceGlobal.archivedSessionIds);
  const pinned = unionList(targetGlobal.pinnedSessionIds, sourceGlobal.pinnedSessionIds);
  const sessionIds = Object.fromEntries(
    Object.entries(targetTable).map(([id, entry]) => [id, sessionIdsOf(entry)]),
  );
  return {
    aborted: false,
    added,
    reusedIds: idMap,
    sessionIds,
    archived,
    pinned,
    defaultWorkspaceId,
    workspaceIds: order,
    workspaces: targetTable,
  };
}

export function dataRootActionOf(facts) {
  const argv = Array.isArray(facts.argv) ? facts.argv : [];
  if (!facts.profileExists) return { kind: 'exit', code: 0, reason: 'no-profile' };
  const migrate = argv.includes('--migrate') || argv.includes('migrate');
  const force = argv.includes('--force');
  const state = facts.patch;
  if (migrate) {
    if (state === null || state === undefined) return { kind: 'migrate', code: 1, outcome: 'no-patch' };
    if (state.broken) return { kind: 'migrate', code: 1, outcome: 'broken-patch' };
    if (state.custom.length > 0) return { kind: 'migrate', code: 1, outcome: 'custom-root' };
    if (!facts.legacyData) return { kind: 'migrate', code: 0, outcome: 'no-legacy', applySharedConfig: true };
    if (facts.markerExists && !force) {
      const missing = Array.isArray(facts.missingProjects) ? facts.missingProjects : [];
      if (missing.length > 0) {
        return { kind: 'migrate', code: 0, outcome: 'already-migrated-missing', missing };
      }
      return { kind: 'migrate', code: 0, outcome: 'already-migrated', applySharedConfig: true };
    }
    return { kind: 'migrate', code: 0, outcome: 'merge' };
  }
  if (state === null || state === undefined) return { kind: 'configure', outcome: 'none' };
  if (state.broken) return { kind: 'configure', outcome: 'none' };
  if (state.custom.length > 0) return { kind: 'configure', outcome: 'custom-root' };
  if (facts.legacyData && !facts.markerExists) return { kind: 'configure', outcome: 'legacy-data' };
  return { kind: 'configure', outcome: 'apply', applySharedConfig: true };
}
