import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const home = process.env.DSH_HOME?.trim() || path.join(os.homedir(), '.dsh');
const profile = process.env.WB_DESKTOP_PROFILE?.trim() || 'desktop';
const profileDir = path.join(home, 'profiles', profile);
const manifestPath = path.join(profileDir, 'package.json');
if (!existsSync(manifestPath)) throw new Error(`Desktop profile 不存在：${manifestPath}。先在 Desktop 里装好工作台`);

mkdirSync(profileDir, { recursive: true });
const patchPath = path.join(profileDir, 'cordis.patch.yml');
const lines = existsSync(patchPath) ? readFileSync(patchPath, 'utf8').split('\n') : [];

const kept = [];
let dropping = false;
for (const line of lines) {
  const bare = line.trim();
  if (bare === '[]') continue;
  if (bare.startsWith('- id: locale')) {
    dropping = true;
    continue;
  }
  if (dropping && (bare.startsWith('- ') || bare.startsWith('#'))) dropping = false;
  if (dropping && bare !== '' && !line.startsWith('  ')) dropping = false;
  if (dropping) continue;
  if (bare.endsWith(': []')) kept.push(line.replace(/:\s*\[\]\s*$/u, ':'));
  else kept.push(line);
}

while (kept.length > 0 && kept[kept.length - 1].trim() === '') kept.pop();
kept.push('- id: locale');
kept.push('  name: "@deepseek-ai/dsh-client-locale"');
kept.push('  config:');
kept.push('    preference: zh');
writeFileSync(patchPath, `${kept.join('\n')}\n`);
console.log(`已把中文 locale 写进 ${profile} profile 的 cordis.patch.yml（插件由插件页安装，不改 package.json）。`);
