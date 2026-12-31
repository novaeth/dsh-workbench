import type { AuthLoss, RecipeAuth } from '../../contract/readers/data.js';
import { authLossScriptLines } from '../git/auth-loss.js';
import { PAGE_CODE, PAGE_HTTP_CODE_PREFIX, pageFailureScript } from './page-probe-protocol.js';

function failOf(codeExpr: string, messageExpr: string): string {
  return pageFailureScript(codeExpr, messageExpr);
}

export function quote(value: string): string {
  return JSON.stringify(value);
}

export function literal(value: unknown): string {
  return JSON.stringify(value);
}

function encodedBody(value: unknown): string {
  return typeof value === 'string' ? literal(value) : `JSON.stringify(${literal(value)})`;
}

export function authOf(auth: RecipeAuth | undefined): RecipeAuth {
  return auth ?? { source: { kind: 'cookie' }, place: { in: 'cookie' } };
}

export function needsToken(auth: RecipeAuth): boolean {
  return auth.kind !== 'none' && auth.source.kind !== 'cookie';
}

export function tokenLines(auth: RecipeAuth, origin: string): string[] {
  if (!needsToken(auth)) return [];
  const source = auth.kind === 'none' ? undefined : auth.source;
  if (source === undefined) return [];
  if (source.kind === 'cookieValue') {
    return [
      '  const cookie = (name) => {',
      '    const hit = document.cookie.split("; ").find((one) => one.startsWith(name + "="));',
      '    return hit === undefined ? "" : decodeURIComponent(hit.slice(name.length + 1));',
      '  };',
      `  const token = cookie(${quote(source.name)});`,
      `  if (token === "") return ${failOf(quote(PAGE_CODE.authFailed), quote('页面里没有这个 cookie'))};`,
    ];
  }
  if (source.kind === 'meta') {
    return [
      `  const meta = document.querySelector(${quote(`meta[name="${source.name}"]`)});`,
      '  const token = meta === null ? "" : (meta.getAttribute("content") || "");',
      `  if (token === "") return ${failOf(quote(PAGE_CODE.authFailed), quote('页面里没有这个 meta'))};`,
    ];
  }
  if (source.kind === 'global') {
    return [
      `  const token = pick(globalThis, ${quote(source.path)});`,
      `  if (typeof token !== "string" || token === "") return ${failOf(quote(PAGE_CODE.authFailed), quote('页面里没有这个全局变量'))};`,
    ];
  }
  if (source.kind === 'storage') {
    const store = source.area === 'local' ? 'localStorage' : 'sessionStorage';
    const path = source.path === undefined ? '' : source.path;
    return [
      `  const raw = ${store}.getItem(${quote(source.key)});`,
      '  let parsed = raw;',
      '  try { parsed = raw === null ? null : JSON.parse(raw); } catch (error) { parsed = raw; }',
      path === '' ? '  const token = parsed;' : `  const token = pick(parsed, ${quote(path)});`,
      `  if (typeof token !== "string" || token === "") return ${failOf(quote(PAGE_CODE.authFailed), quote('页面里没有这个 token'))};`,
    ];
  }
  if (source.kind === 'endpoint') {
    const method = source.method ?? 'GET';
    const hasBody = source.body !== undefined;
    const endpointUrl = source.url.startsWith('/') ? `${origin}${source.url}` : source.url;
    return [
      '  let pre;',
      '  try {',
      `    pre = await fetch(${quote(endpointUrl)}, { method: ${quote(method)}, credentials: "include", headers: { "content-type": "application/json" }${hasBody ? `, body: ${encodedBody(source.body)}` : ''} });`,
      '  } catch (error) {',
      `    return ${failOf(quote(PAGE_CODE.fetchFailed), 'String(error)')};`,
      '  }',
      `  if (pre.status === 401) return ${failOf(quote(PAGE_CODE.notLoggedIn), quote('HTTP 401'))};`,
      '  const preText = await pre.text();',
      `  if (pre.status === 403) return ${failOf(quote(PAGE_CODE.forbidden), '"HTTP 403" + (preText === "" ? "" : " " + preText.slice(0, 200))')};`,
      `  if (!pre.ok) return ${failOf(`${quote(PAGE_HTTP_CODE_PREFIX)} + pre.status`, '"HTTP " + pre.status + (preText === "" ? "" : " " + preText.slice(0, 200))')};`,
      '  let preJson;',
      '  try { preJson = JSON.parse(preText); } catch (error) {',
      `    return ${failOf(quote(PAGE_CODE.shape), quote('换登录态时返回的不是 JSON'))};`,
      '  }',
      `  const token = pick(preJson, ${quote(source.path)});`,
      `  if (typeof token !== "string" || token === "") return ${failOf(quote(PAGE_CODE.authFailed), quote('换登录态时没拿到 token'))};`,
    ];
  }
  return [];
}

export function runtimeLines(authLoss: AuthLoss | undefined): string[] {
  return [
    '  const pick = (value, path) => String(path).split(".").filter((key) => key !== "").reduce((one, key) => (one === null || one === undefined ? one : one[key]), value);',
    '  const set = (target, path, value) => { const parts = String(path).split("."); let at = target; for (let index = 0; index < parts.length - 1; index += 1) { const key = parts[index]; if (at[key] === null || typeof at[key] !== "object") at[key] = {}; at = at[key]; } at[parts[parts.length - 1]] = value; return target; };',
    ...authLossScriptLines(authLoss),
    '  const sizeOf = (text) => typeof TextEncoder === "undefined" ? String(text).length : new TextEncoder().encode(String(text)).length;',
    '  const bodyOf = (raw, contentType) => {',
    '    if (raw === undefined) return undefined;',
    '    if (contentType === "form") return raw instanceof URLSearchParams ? raw : new URLSearchParams(raw);',
    '    return typeof raw === "string" ? raw : JSON.stringify(raw);',
    '  };',
    '  const readResponse = async (res, spec) => {',
    '    const status = res.status;',
    `    if (status === 401) return ${failOf(quote(PAGE_CODE.notLoggedIn), quote('HTTP 401'))};`,
    '    if (status === 403) {',
    '      let body = "";',
    '      try { body = await res.text(); } catch (error) { body = ""; }',
    '      let json = null;',
    '      try { json = JSON.parse(body); } catch (error) { json = null; }',
    '      const lost = json === null ? null : authLostOf(json);',
    `      if (lost !== null) return ${failOf(quote(PAGE_CODE.notLoggedIn), 'lost')};`,
    `      return ${failOf(quote(PAGE_CODE.forbidden), '"HTTP 403" + (body === "" ? "" : " " + body.slice(0, 200))')};`,
    '    }',
    `    if (res.redirected && String(res.url).indexOf("/login") >= 0) return ${failOf(quote(PAGE_CODE.notLoggedIn), quote('跳到了登录页'))};`,
    '    if (!res.ok) {',
    '      let body = "";',
    '      try { body = await res.text(); } catch (error) { body = ""; }',
      `      return ${failOf(`${quote(PAGE_HTTP_CODE_PREFIX)} + status`, '"HTTP " + status + (body === "" ? "" : " " + body.slice(0, 200))')};`,
    '    }',
    '    if (spec.kind === "bytes") {',
    '      const blob = await res.blob();',
      `      if (blob.size > spec.maxBytes) return ${failOf(quote(PAGE_CODE.tooLarge), '"响应超过 " + spec.maxBytes + " 字节"')};`,
    '      const buffer = new Uint8Array(await blob.arrayBuffer());',
    '      let binary = "";',
    '      for (let at = 0; at < buffer.length; at += 8192) binary += String.fromCharCode.apply(null, buffer.subarray(at, at + 8192));',
    '      return { ok: true, kind: "bytes", value: { base64: btoa(binary), size: blob.size, contentType: blob.type || "" }, raw: null };',
    '    }',
    '    const text = await res.text();',
    `    if (sizeOf(text) > spec.maxBytes) return ${failOf(quote(PAGE_CODE.tooLarge), '"响应超过 " + spec.maxBytes + " 字节"')};`,
    '    if (spec.kind === "text") return { ok: true, kind: "text", value: text, raw: text };',
    '    if (spec.kind === "html") {',
    '      const doc = new DOMParser().parseFromString(text, "text/html");',
    '      const nodes = Array.from(doc.querySelectorAll(spec.selector));',
    '      const value = nodes.map((node) => {',
    '        if (spec.fields === undefined) return { text: String(node.textContent || "").trim(), html: node.innerHTML };',
    '        const row = {};',
    '        for (const name of Object.keys(spec.fields)) {',
    '          const found = node.querySelector(spec.fields[name]);',
    '          row[name] = found === null ? null : String(found.textContent || "").trim();',
    '        }',
    '        return row;',
    '      });',
    '      return { ok: true, kind: "html", value: value, raw: value };',
    '    }',
    '    if (text.trim() === "") return { ok: true, kind: "json", value: null, raw: null };',
    '    let json;',
    '    try { json = JSON.parse(text); } catch (error) {',
      `      return ${failOf(quote(PAGE_CODE.shape), quote('返回的不是 JSON（可能跳到登录页了）'))};`,
    '    }',
    '    const lost = authLostOf(json);',
    `    if (lost !== null) return ${failOf(quote(PAGE_CODE.notLoggedIn), 'lost')};`,
    '    if (spec.path === undefined) return { ok: true, kind: "json", value: json, raw: json };',
    '    const value = pick(json, spec.path);',
    `    if (value === undefined) return ${failOf(quote(PAGE_CODE.pathMissing), '"返回里没有 " + spec.path + " 这一格"')};`,
    '    return { ok: true, kind: "json", value: value, raw: json };',
    '  };',
    '  const probe = async (spec) => {',
    '    const headers = Object.assign({}, spec.headers || {});',
    '    if (spec.body !== undefined && !Object.keys(headers).some((key) => key.toLowerCase() === "content-type")) {',
    '      headers["content-type"] = spec.contentType === "form" ? "application/x-www-form-urlencoded" : "application/json";',
    '    }',
    '    const init = { method: spec.method, credentials: "include", headers };',
    '    if (spec.body !== undefined) init.body = spec.body;',
    '    if (spec.signal !== undefined) init.signal = spec.signal;',
    '    let res;',
    '    try {',
    '      res = await fetch(spec.url, init);',
    '    } catch (error) {',
    '      const timeout = spec.timeout === true && error !== null && typeof error === "object" && error.name === "TimeoutError";',
      `      return ${failOf(`timeout ? ${quote(PAGE_CODE.timeout)} : ${quote(PAGE_CODE.fetchFailed)}`, 'String(error)')};`,
    '    }',
    '    const readSpec = Object.assign({}, spec, spec.response || {});',
    '    return readResponse(res, readSpec);',
    '  };',
  ];
}
