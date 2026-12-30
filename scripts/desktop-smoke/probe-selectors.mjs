import { copyOf, copyPattern, copyStemPattern } from './smoke-copy.mjs';

export const WORKSHOP_TITLE = '工作台DIY';
export const DIY_MODE_NAME = '工作台 DIY 模式';
export const DIALOG_SELECTOR = '[role="dialog"], [aria-modal="true"], dialog[open]';
export const addOpenTexts = copyOf('panels.market.add.open');
export const addRunTexts = copyOf('panels.market.install');
export const addCloseTexts = copyOf('panels.market.add.close');
export const ADD_INSPECT_ATTEMPTS = 3;
export const specLabels = copyOf('panels.market.add.specLabel');
export const SPEC_FIELD_SELECTOR = specLabels.map((one) => `input[aria-label="${one}"]`).join(', ');
export const pluginPreviewRe = copyStemPattern([
  'panels.market.add.pluginPreview',
  'panels.market.add.pluginAlias',
]);
export const pluginInstalledRe = copyStemPattern(['panels.market.add.installedPlugin']);
export const inspectTimeoutTexts = copyOf('panels.market.add.inspectTimeout');
export const workbenchTitles = copyOf('panels.market.workbenchName');
export const legacyMarketOpenTexts = [
  'Workbench module market',
  'Open the module market',
  'Browse modules',
  'Choose modules',
];
export const legacyUpdateTexts = ['Upgrade', 'Update', '升级', '更新'];
export const marketOpenTexts = [
  ...new Set([
    ...copyOf('panels.tab.market'),
    ...copyOf('panels.browseMarket'),
    ...legacyMarketOpenTexts,
  ]),
];
export const marketInstalledTexts = copyOf('panels.market.tabInstalled');
export function labelPrefixesOf(key) {
  return [
    ...new Set(
      copyOf(key).map((text) => {
        const cut = text.indexOf('{');
        return cut === -1 ? text.trim() : text.slice(0, cut);
      }),
    ),
  ];
}
export const marketOpenEntryPrefixes = labelPrefixesOf('panels.discover.openEntry');
export const marketInstallPrefixes = [
  ...new Set([
    ...labelPrefixesOf('panels.discover.installTitle'),
    ...labelPrefixesOf('panels.discover.installVersionTitle'),
  ]),
];
export const workbenchUpdateTexts = [...new Set([...copyOf('panels.market.update'), ...legacyUpdateTexts])];
export const checkUpdatesTexts = copyOf('panels.market.checkUpdates');
export const checkStateTexts = [
  ['checking', copyOf('panels.market.checkingNow')],
  ['notChecked', copyOf('panels.market.notCheckedYet')],
  ['failed', copyOf('panels.market.checkFailed')],
];
export const selfUpdateReadyRe = copyPattern(['panels.market.selfUpdatePendingRestart']);
export const selfUpdateFailedRe = copyPattern([
  'panels.market.selfUpdateRetry',
  'panels.market.selfUpdateReinstallFailed',
  'panels.market.selfUpdateReinstallStopped',
]);
export const addModuleSettledRe = copyPattern([
  'panels.market.add.installingTitle',
  'panels.market.add.installedTitle',
  'panels.market.add.failedTitle',
  'panels.market.add.cancelledTitle',
]);
export const addModuleInstalledRe = copyPattern(['panels.market.add.installedTitle']);
export const addModuleResultRe = copyPattern([
  'panels.market.add.installedTitle',
  'panels.market.add.failedTitle',
  'panels.market.add.cancelledTitle',
]);
export const addModuleFailedRe = copyPattern([
  'panels.market.add.failedTitle',
  'panels.market.add.cancelledTitle',
]);
export const marketOutcomeRe = new RegExp(
  [
    'Installed:',
    'restart once',
    'Failed:',
    "Didn't install",
    'Not installable',
    'no newer version',
    'could not be installed',
    copyPattern(['panels.market.add.failedTitle']).source,
    copyPattern(['panels.market.add.cancelledTitle']).source,
  ].join('|'),
  'iu',
);

export function dialogScope() {
  return `(() => {
  const direct = document.querySelector(${JSON.stringify(DIALOG_SELECTOR)});
  if (direct !== null) return direct;
  const labels = ${JSON.stringify(specLabels)};
  const field = [...document.querySelectorAll('input[aria-label]')].find((node) => labels.includes(node.getAttribute('aria-label') ?? ''));
  if (field === undefined) return document.body;
  const actions = ${JSON.stringify([...addRunTexts, ...addCloseTexts])};
  let node = field.parentElement;
  while (node !== null && ![...node.querySelectorAll('button')].some((one) => actions.includes((one.innerText ?? '').trim()))) node = node.parentElement;
  return node ?? document.body;
})()`;
}

export function clickExpression(texts, scope = 'document') {
  const root = scope === 'dialog' ? dialogScope() : scope === 'document' ? 'document' : `(${scope})`;
  return `(() => {
  const wanted = ${JSON.stringify(texts)};
  const root = ${root};
  if (root === null || root === undefined) return 'missing';
  const nodes = [...root.querySelectorAll('button, a, [role="button"], [role="tab"]')].filter((node) => node.disabled !== true && node.getAttribute('aria-disabled') !== 'true');
  const labelOf = (node) => (node.getAttribute('aria-label') ?? '').trim();
  const textOf = (node) => (node.innerText ?? '').trim();
  for (const text of wanted) {
    const exact = nodes.find((node) => textOf(node) === text || labelOf(node) === text);
    if (exact !== undefined) { exact.click(); return text; }
  }
  for (const text of wanted) {
    const loose = nodes.find((node) => textOf(node).includes(text) || labelOf(node).includes(text));
    if (loose !== undefined) { loose.click(); return '~' + text; }
  }
  return 'missing';
})()`;
}

export function workbenchRowScope() {
  return `(() => {
  const titles = ${JSON.stringify(workbenchTitles)};
  const visible = (node) => node.getClientRects().length > 0;
  const titled = (node) => {
    const leaf = [...node.querySelectorAll('*')].some((child) => child.children.length === 0 && titles.includes((child.textContent ?? '').trim()));
    return leaf || titles.some((title) => (node.innerText ?? '').trim().startsWith(title));
  };
  const rows = [...document.querySelectorAll('li')].filter(titled);
  return rows.find(visible) ?? rows[0] ?? null;
})()`;
}
