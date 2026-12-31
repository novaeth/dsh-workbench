export const UNIT_ID_SOURCE = '[a-z][a-z0-9-]*';

export const UNIT_ID_SHAPE = /^[a-z][a-z0-9-]*$/;

/**
 * 单元 id（以及同形的站点短名 / 上下文引用类别）的形状规则：小写字母开头，只含小写字母、数字与连字符。
 * @param value 待判的值。
 * @returns 形状对得上时为 true。
 */
export function isUnitId(value: unknown): value is string {
  return typeof value === 'string' && UNIT_ID_SHAPE.test(value);
}

/**
 * 单元 id 形状不对时给出唯一口径的说明。
 * @param value 待判的值。
 * @returns 过了是 undefined，否则是一句话（带原值与期望形状）。
 */
export function unitIdProblemOf(value: unknown): string | undefined {
  if (isUnitId(value)) return undefined;
  return `unit 要是小写字母开头的标识符（只含小写字母、数字、连字符），现在是 ${JSON.stringify(value)}`;
}
