import type { DshClientContext } from '@dsh-workbench/shared';
import type { ContextRef } from '@dsh-workbench/shared';
import { currentContextChips, type ChipResult, type ContextChipsDeps } from './context-chips-runtime';

/**
 * 对话 `@` 引用源报名用的名字：引用、lexicon 与编解码都挂在这个 source 名下。
 */
export { CONTEXT_SOURCE } from './context-chips-runtime';

/**
 * `addContextChip` 的结果：`inserted` 真插进输入框了、`unavailable` 这台 dsh 缺服务或当时插不进去。
 */
export type { ChipResult } from './context-chips-runtime';

/**
 * 装引用源要的外壳依赖：现在这个会话是哪一个 —— 拿不到 session id 就插不了。
 */
export type { ContextChipsDeps } from './context-chips-runtime';

/**
 * 外壳启动、拿到 dsh 的 client context 之后调一次：把 `@` 引用源注册进对话输入框；
 * dsh 没给 `inputTriggers` 时不装、也不报错。
 */
export function installContextChips(ctx: DshClientContext, deps: ContextChipsDeps): void {
  currentContextChips().install(ctx, deps);
}

/**
 * 要往当前对话输入框插一条 `@` 引用时调用（卡片上“发到对话”那类动作）：同步返回，只反映当场这一拍 ——
 * 没插进去会自己再试几拍，后面成功了也不会回头改这个返回值。没装过 / 没会话 / 拿不到输入框都回 `unavailable`。
 */
export function addContextChip(ref: ContextRef, label: string): ChipResult {
  return currentContextChips().add(ref, label);
}

/**
 * 把编好的引用串码成带 `@` 的标记文本（输入框里显示与复制到剪贴板都是这一份）；认不出的串原样加个 `@`。
 */
export { serializeChipRef } from './context-chips-runtime';
