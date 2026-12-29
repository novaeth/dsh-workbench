import { keyLiteral, tsLiteral } from './datasource-file.mjs';
import { generatedFileOf } from './generated-file.mjs';

export const SITES_FILE = 'src/sites.ts';

export function sitesEntriesOf(sites) {
  return Object.entries(sites ?? {}).filter(([, site]) => site !== undefined && site !== null);
}

export function renderSites(sites) {
  const entries = sitesEntriesOf(sites);
  const lines = ['export const SITES = {'];
  for (const [name, site] of entries) {
    lines.push(`  ${keyLiteral(name)}: ${tsLiteral(site, 1)},`);
  }
  lines.push('} as const;', '', 'export type SiteName = keyof typeof SITES;', '');
  return lines.join('\n');
}

export const sitesFile = generatedFileOf({
  path: SITES_FILE,
  header: 'export const SITES = {',
  headerText: 'export const SITES',
  applies: (sites) => sitesEntriesOf(sites).length > 0,
  render: (sites) => renderSites(sites),
  unused: () => `${SITES_FILE} 存在，但清单 dsh.workbench.host.sites 中没有站点 —— 请补回清单，或删除该生成物`,
  missing: () => `${SITES_FILE} 不存在 —— 清单中有站点表，就应有生成物，请运行 \`dsh-wb-module sync\``,
  stale: () => `${SITES_FILE} 与清单的站点表对不上（生成物过期，或有人手动修改过）—— 请运行 \`dsh-wb-module sync\` 刷新`,
});

export function sitesProblemOf(dir, sites) {
  return sitesFile.problemOf(dir, sites);
}
