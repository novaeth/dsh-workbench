import { isUnitId, UNIT_ID_SOURCE } from '../contract/unit/unit-id.js';

/**
 * 引用标记的固定名字；完整标记是 @<这个名字>:<编码文本>，改它等于作废历史会话里已写下的引用。
 */
export const CONTEXT_MARKER_NAME = '工作台';

/**
 * 一条解析后的引用（种类加路径分段）：输入框写标记时产出，跳转与展示时消费。
 */
export interface ContextRef {
  readonly kind: string;
  readonly parts: readonly string[];
}

/**
 * 把引用拼回标记体里的那一段文本（不含 @ 与标记名）。
 * @param ref 要拼的引用。
 * @returns 形如 kind:part/part；分段里的 / 不转义，所以分段名本身不能含 /。
 */
export function encodeRef(ref: ContextRef): string {
  return `${ref.kind}:${ref.parts.join('/')}`;
}

/**
 * 拼出 @ 后面那半截（标记名加已编码文本），比较与拼接都用它。
 * @param encoded encodeRef 的结果。
 * @returns 形如 工作台:file:src/a.ts。
 */
export function markerBody(encoded: string): string {
  return `${CONTEXT_MARKER_NAME}:${encoded}`;
}

/**
 * 把一条引用拼成能写进对话文本的完整标记。
 * @param ref 要标记的引用。
 * @returns 形如 @工作台:file:src/a.ts 的一段文本。
 */
export function buildMarker(ref: ContextRef): string {
  return `@${markerBody(encodeRef(ref))}`;
}

/**
 * 宽松解码：只按第一个冒号与 `/` 切段，丢掉空段，不检查 kind 形状。
 * @param text 形如 kind:part/part 的已编码引用。
 * @returns 解析出的引用；没有冒号、没有 kind 或没有分段时 undefined。
 */
export function decodeLenient(text: string): ContextRef | undefined {
  const at = text.indexOf(':');
  if (at <= 0 || at === text.length - 1) return undefined;
  const kind = text.slice(0, at);
  const parts = text.slice(at + 1).split('/').filter((part) => part !== '');
  if (parts.length === 0) return undefined;
  return { kind, parts };
}

/**
 * 严格解码：在宽松切段之上要求 kind 是小写字母开头的单元 id 形状。
 * @param text 形如 kind:part/part 的已编码引用。
 * @returns 解析出的引用；形状不对时 undefined。
 */
export function decodeStrict(text: string): ContextRef | undefined {
  const ref = decodeLenient(text);
  if (ref === undefined || !isUnitId(ref.kind)) return undefined;
  return ref;
}

const MARKER = new RegExp(`@${CONTEXT_MARKER_NAME}:(${UNIT_ID_SOURCE}:[A-Za-z0-9._~%#/-]+)`, 'g');
const TRAILING_PUNCTUATION = /[.,;:!?]+$/;

/**
 * 从一段对话文本里扫出所有合法的引用标记：裁掉句尾 ASCII 标点、按首次出现顺序去重。
 * @param text 任意对话文本。
 * @returns 扫到的引用列表；没有时为空数组。
 */
export function scanMarkers(text: string): ContextRef[] {
  const seen = new Set<string>();
  const refs: ContextRef[] = [];
  for (const match of String(text ?? '').matchAll(MARKER)) {
    const raw = match[1].replace(TRAILING_PUNCTUATION, '');
    const ref = decodeStrict(raw);
    if (ref === undefined) continue;
    const key = encodeRef(ref);
    if (seen.has(key)) continue;
    seen.add(key);
    refs.push(ref);
  }
  return refs;
}
