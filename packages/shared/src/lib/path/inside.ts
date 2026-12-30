/** 判路径在根内时的选项。 */
export interface PathInsideOptions {
  readonly equal?: boolean | undefined;
  readonly fold?: boolean | undefined;
}

/**
 * 把路径归一成可比较的斜杠形式：分隔符统一成 `/`（`\` 与 `/` 都认），去掉末尾的 `/`。
 * @param value - 要归一的路径。
 * @param fold - 是否按 Windows 习惯去首尾空白，并把盘符 / UNC 前缀转小写。
 * @returns 归一路径；空串给空串。
 */
export function comparablePathOf(value: string, fold: boolean): string {
  const trimmed = fold ? value.trim() : value;
  if (trimmed === '') return '';
  const slashed = trimmed.replace(/\\/gu, '/');
  const stripped = slashed.replace(/\/+$/u, '');
  const base = stripped === '' ? (slashed.startsWith('/') ? '/' : '') : stripped;
  if (!fold) return base;
  return /^[A-Za-z]:/u.test(base) || base.startsWith('//') ? base.toLowerCase() : base;
}

/**
 * 判一个路径落不落在根里（按路径段前缀比，不是字符串包含）；不做 realpath，也不解析 `..`，调用方先自行解析。
 * @param root - 根路径。
 * @param target - 要判的路径。
 * @param options - `equal` 控制等值算不算（默认算）；`fold` 打开时按 Windows 习惯归一并忽略盘符大小写。
 * @returns 目标等于根或其下级给 `true`；空路径或根外给 `false`。
 */
export function pathInside(root: string, target: string, options: PathInsideOptions = {}): boolean {
  const fold = options.fold === true;
  const base = comparablePathOf(root, fold);
  const candidate = comparablePathOf(target, fold);
  if (base === '' || candidate === '') return false;
  if (candidate === base) return options.equal !== false;
  return candidate.startsWith(base.endsWith('/') ? base : `${base}/`);
}