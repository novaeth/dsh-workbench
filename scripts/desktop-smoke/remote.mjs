import { desktopUrlOf, FIXTURE } from './fixture.mjs';

function desktopOf(platform) {
  return platform === 'win' ? FIXTURE.desktop.windowsX64 : FIXTURE.desktop.macosArm64;
}

function fieldOf(text, name) {
  const found = new RegExp(`^${name}:\\s*(?:>[-+]?\\s*\\n\\s*)?(\\S+)`, 'mu').exec(text);
  return found?.[1] ?? '';
}

async function headOf(url) {
  const response = await fetch(url, { method: 'HEAD', redirect: 'follow' });
  if (!response.ok) throw new Error(`${url} -> ${response.status}`);
  const etag = (response.headers.get('etag') ?? '').replace(/^"|"$/gu, '');
  return { etag, response };
}

export async function latestDesktopOf(platform) {
  const desktop = desktopOf(platform);
  if (desktop.feed === undefined) {
    const url = desktopUrlOf(desktop.url);
    const head = await headOf(url);
    const disposition = head.response.headers.get('content-disposition') ?? '';
    const version = /filename="deepseek-harness-([^"]+?)-(?:mac|win)-/u.exec(disposition)?.[1] ?? '';
    return { version, url, etag: head.etag };
  }
  const feed = await fetch(desktop.feed, { redirect: 'follow' });
  if (!feed.ok) throw new Error(`${desktop.feed} -> ${feed.status}`);
  const text = await feed.text();
  const url = fieldOf(text, 'path');
  const artifact = platform === 'mac' && url.endsWith('.zip') ? `${url.slice(0, -4)}.dmg` : url;
  if (artifact === '') throw new Error(`${desktop.feed} 里没有 path`);
  const head = await headOf(artifact);
  return { version: fieldOf(text, 'version'), url: artifact, etag: head.etag };
}
