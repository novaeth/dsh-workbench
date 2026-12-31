export interface GitAddress {
  readonly kind: 'https' | 'ssh';
  readonly host: string;
  readonly path: string;
  readonly user?: string;
  readonly port?: number;
}

export interface GitTransportCandidate {
  readonly kind: 'https' | 'ssh';
  readonly url: string;
}

const SCP = /^(?:([A-Za-z0-9._-]+)@)?([A-Za-z0-9.-]+):(?!\/)(\S+)$/;
const SCP_PROTOCOL_WORD = /^(?:file|link|npm|workspace|git|https?|ssh|github|gitlab|bitbucket)$/i;

export function gitSourceTextOf(url: string): string {
  return url.trim().replace(/^git\+/, '');
}

export function gitPathTextOf(pathname: string): string {
  return pathname.replace(/^\/+/, '').replace(/\/+$/, '');
}

/**
 * 把一个 git 地址拆成「哪台主机 + 哪个路径」，不管发布者当初用的是 https、ssh 还是
 * scp 那种 `git@host:path` 写法；认不出来给 undefined。
 */
export function gitAddressOf(url: string): GitAddress | undefined {
  const text = gitSourceTextOf(url);
  if (text === '') return undefined;
  if (text.includes('://')) {
    let parsed: URL;
    try {
      parsed = new URL(text);
    } catch {
      return undefined;
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:' && parsed.protocol !== 'ssh:') {
      return undefined;
    }
    const path = gitPathTextOf(parsed.pathname);
    if (path === '') return undefined;
    const port = parsed.port === '' ? undefined : Number(parsed.port);
    const shared = {
      host: parsed.hostname,
      path,
      ...(port === undefined ? {} : { port }),
    };
    if (parsed.protocol !== 'ssh:') return { kind: 'https', ...shared };
    return { kind: 'ssh', ...shared, ...(parsed.username === '' ? {} : { user: parsed.username }) };
  }
  const scp = SCP.exec(text);
  if (scp === null) return undefined;
  const host = scp[2] ?? '';
  if (scp[1] === undefined && (!host.includes('.') || SCP_PROTOCOL_WORD.test(host))) return undefined;
  const path = gitPathTextOf(scp[3] ?? '');
  if (path === '') return undefined;
  return {
    kind: 'ssh',
    host,
    path,
    ...(scp[1] === undefined ? {} : { user: scp[1] }),
  };
}

/** 一份地址的规范写法：ssh 一律成 `ssh://user@host/path`（pnpm 认这个），https 原样。 */
export function gitAddressText(address: GitAddress): string {
  const port = address.port === undefined ? '' : `:${String(address.port)}`;
  if (address.kind === 'ssh') {
    return `ssh://${address.user === undefined || address.user === '' ? 'git' : address.user}@${address.host}${port}/${address.path}`;
  }
  return `https://${address.host}${port}/${address.path}`;
}

export function gitHttpsUrlOf(url: string): string {
  const text = String(url).trim();
  if (!text.startsWith('git@')) return text;
  const address = gitAddressOf(text);
  if (address !== undefined) return gitAddressText({ kind: 'https', host: address.host, path: address.path });
  const rest = text.slice(4);
  const at = rest.indexOf(':');
  if (at === -1) return text;
  return `https://${rest.slice(0, at)}/${rest.slice(at + 1)}`;
}

/**
 * 同一个仓库的两种读法，发布者用的那种排前面。ssh 那条一律规范成 `ssh://` 形式，
 * 因为 `git@host:path` 拼进安装 spec 时 pnpm 不认；https 那条保留发布者的原样（含 http）。
 */
export function gitTransportCandidates(
  url: string,
  preferred?: GitTransportCandidate['kind'],
): readonly GitTransportCandidate[] {
  const candidates = transportCandidatesOf(url);
  if (preferred === undefined) return candidates;
  return [...candidates].sort(
    (left, right) => Number(right.kind === preferred) - Number(left.kind === preferred),
  );
}

function transportCandidatesOf(url: string): readonly GitTransportCandidate[] {
  const address = gitAddressOf(url);
  if (address === undefined) {
    const only = gitSourceTextOf(url);
    return only === '' ? [] : [{ kind: only.startsWith('ssh') ? 'ssh' : 'https', url: only }];
  }
  const primary: GitTransportCandidate = {
    kind: address.kind,
    url: address.kind === 'ssh' ? gitAddressText(address) : gitSourceTextOf(url),
  };
  const other: GitTransportCandidate =
    address.kind === 'https'
      ? { kind: 'ssh', url: gitAddressText({ kind: 'ssh', host: address.host, path: address.path }) }
      : { kind: 'https', url: gitAddressText({ kind: 'https', host: address.host, path: address.path }) };
  return other.url === primary.url ? [primary] : [primary, other];
}
