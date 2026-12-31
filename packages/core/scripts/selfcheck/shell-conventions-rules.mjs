import { classNamesIn, cssRootOf, selectorMatchesIn } from '../../../module-tools/src/build/css-facts.mjs';

const CARD_VOCABULARY = ['wb-card', 'wb-cardBody', 'wb-rows', 'wb-row', 'wb-rowKey', 'wb-panelBody'];
const REGISTERED_HOOKS = ['[data-wb-dot]'];

export function wbHooksIn(source) {
  return [...new Set(selectorMatchesIn(cssRootOf(source), /\[data-wb-[a-z0-9-]+\]/g))];
}

export function wbHooksOf(sheets) {
  const present = new Set(sheets.flatMap((sheet) => wbHooksIn(sheet.text)));
  const unregistered = [...present].filter((name) => !REGISTERED_HOOKS.includes(name));
  const stale = REGISTERED_HOOKS.filter((name) => !present.has(name));
  return {
    passed: unregistered.length === 0 && stale.length === 0,
    detail:
      [
        unregistered.length === 0 ? '' : `新钩子：${unregistered.join('、')}`,
        stale.length === 0 ? '' : `在册却没用了（删掉登记）：${stale.join('、')}`,
      ]
        .filter(Boolean)
        .join(' · ') || `在册 ${REGISTERED_HOOKS.length} 条：${REGISTERED_HOOKS.join('、')}`,
  };
}

export function postChannelOwnersOf(source) {
  const owners = ['registerPrefs', 'registerActions', 'registerProvision', 'registerPanelState'].map((fn) => ({
    fn,
    sites: (source.match(new RegExp(`${fn}\\(`, 'g')) ?? []).length,
  }));
  return {
    passed: owners.every((item) => item.sites === 1),
    detail: owners.map((item) => `${item.fn}=${item.sites}`).join(' '),
  };
}

export function seedIsolationOf({ seed, patchDocument, isolationExists }) {
  const sharesRoot = seed.includes('scripts/share-data-root.mjs');
  const stripsEmptyArray = patchDocument.includes("line.trim() !== '[]'");
  return {
    passed: sharesRoot && !isolationExists && !seed.includes('id: session-persistence-jsonl') && stripsEmptyArray,
    detail: `seed ${sharesRoot ? '走共用数据根' : '没走'} · 隔离补丁${isolationExists ? '还在' : '已删'} · 空数组${stripsEmptyArray ? '会让位' : '没让位'}`,
  };
}

export function cardVocabularyOf(sheets) {
  const declared = new Set(sheets.flatMap((sheet) => [...classNamesIn(cssRootOf(sheet.text))]));
  const gone = CARD_VOCABULARY.filter((name) => !declared.has(name));
  return {
    passed: gone.length === 0,
    detail:
      gone.length === 0
        ? `${CARD_VOCABULARY.length} 个代表类都在（${sheets.length} 份样式表）`
        : `少了几条：${gone.join('、')}`,
  };
}
