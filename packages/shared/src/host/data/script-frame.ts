import type { AuthLoss, CredentialPlace, RecipeAuth } from '../../contract/readers/data.js';
import { authOf, literal, needsToken, quote, runtimeLines, tokenLines } from './page-probe-auth.js';
import { PAGE_CODE, pageRefusalScript } from './page-probe-protocol.js';

export interface ScriptFrame {
  readonly origin: string;
  readonly auth?: RecipeAuth | undefined;
  readonly authLoss?: AuthLoss | undefined;
  readonly headers?: Readonly<Record<string, string>> | undefined;
}

function queryTokenAppendOf(place: { readonly name: string }): string {
  return `(url.indexOf("?") === -1 ? "?" : "&") + ${quote(`${place.name}=`)} + encodeURIComponent(token)`;
}

export function placeInjectionLines(
  place: CredentialPlace | undefined,
  needs: boolean,
  contentType: 'json' | 'form',
): readonly string[] {
  if (place === undefined || !needs) return [];
  if (place.in === 'header') return [`  headers[${quote(place.name)}] = ${quote(place.prefix ?? '')} + token;`];
  if (place.in === 'query') return [`  url += ${queryTokenAppendOf(place)};`];
  if (place.in === 'body') {
    return contentType === 'form'
      ? [`  body.set(${quote(place.field)}, token);`]
      : [`  set(body, ${quote(place.field)}, token);`];
  }
  return [];
}

export function urlTokenHelperLines(place: CredentialPlace | undefined, needs: boolean): readonly string[] {
  if (place?.in === 'query' && needs) return [`  const withToken = (url) => url + ${queryTokenAppendOf(place)};`];
  return ['  const withToken = (url) => url;'];
}

export function scriptFrame(frame: ScriptFrame, bodyLines: readonly string[]): string {
  const auth = authOf(frame.auth);
  const lines: string[] = [
    '(async () => {',
    `  if (location.origin !== ${quote(frame.origin)}) return ${pageRefusalScript(quote(PAGE_CODE.notOnSite))};`,
    ...runtimeLines(frame.authLoss),
    ...tokenLines(auth, frame.origin),
  ];
  if (frame.headers !== undefined) {
    lines.push(`  const headers = ${literal(frame.headers)};`);
    const place = auth.kind === 'none' ? undefined : auth.place;
    if (place?.in === 'header') lines.push(...placeInjectionLines(place, needsToken(auth), 'json'));
  }
  return [...lines, ...bodyLines, '})()'].join('\n');
}