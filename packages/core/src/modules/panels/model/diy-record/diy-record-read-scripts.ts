import {
  RECORD_DOM_IDS,
  RECORD_WAKE_NAME,
  clearWindowKeysSnippet,
  readRecordStateSnippet,
  recordKeysConst,
  recordPageSnippet,
  recordStopReceiptSnippet,
  removeRecordBarResizeSnippet,
} from './diy-record-page-protocol';

export const RECORD_READ_SCRIPT = `(async () => {
${recordKeysConst(['KEY', 'KEEP', 'OFF'])}
  const BEAT_WAIT = 3000;
${readRecordStateSnippet()}
  if (state === null || typeof state !== 'object') return { ok: false, code: 'not-armed', phase: 'none', calls: [], hooked: false };
${recordPageSnippet()}
  if (typeof window[OFF] !== 'function' || document.getElementById('${RECORD_DOM_IDS.bar}') === null) return page(false);
  let resolveWake = null;
  const woken = new Promise((resolve) => {
    resolveWake = resolve;
  });
  const onBeat = () => {
    const go = resolveWake;
    resolveWake = null;
    if (go !== null) go();
  };
  window.${RECORD_WAKE_NAME} = onBeat;
  let timer = null;
  await Promise.race([woken, new Promise((resolve) => { timer = setTimeout(resolve, BEAT_WAIT); })]);
  if (timer !== null) clearTimeout(timer);
  if (window.${RECORD_WAKE_NAME} === onBeat) window.${RECORD_WAKE_NAME} = null;
  return page(true);
})()`;

export const RECORD_STOP_SCRIPT = `(() => {
${recordKeysConst(['KEY', 'KEEP', 'OFF', 'BAR', 'FRESH'])}
${readRecordStateSnippet()}
  let unhooked = 0;
  if (typeof window[OFF] === 'function') {
    try {
      window[OFF]();
      unhooked = 1;
    } catch (error) {}
  }
  const shell = window[BAR];
${removeRecordBarResizeSnippet()}
  const bar = document.getElementById('${RECORD_DOM_IDS.bar}');
  if (bar !== null) bar.remove();
  const glow = document.getElementById('${RECORD_DOM_IDS.glow}');
  if (glow !== null) glow.remove();
  const sheet = document.getElementById('${RECORD_DOM_IDS.barStyle}');
  if (sheet !== null) sheet.remove();
${clearWindowKeysSnippet()}
  try {
    sessionStorage.removeItem(KEEP);
  } catch (error) {}
${recordStopReceiptSnippet()}
})()`;

export const RECORD_SNAP_SCRIPT = `(() => {
${recordKeysConst(['KEY', 'KEEP'])}
${readRecordStateSnippet()}
  if (state === null || typeof state !== 'object') return { ok: false, code: 'not-armed' };
  const snap = state.snap;
  if (snap === null || typeof snap !== 'object') return { ok: false, code: 'no-snap' };
  return {
    ok: true,
    href: String(snap.href === undefined ? '' : snap.href),
    title: String(snap.title === undefined ? '' : snap.title),
    at: typeof snap.at === 'number' ? snap.at : 0,
    bytes: typeof snap.bytes === 'number' ? snap.bytes : 0,
    truncated: snap.truncated === true,
    html: String(snap.html === undefined ? '' : snap.html),
    fields: Array.isArray(snap.fields) ? snap.fields : [],
  };
})()`;
