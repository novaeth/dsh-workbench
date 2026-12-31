import type { Dictionaries } from './index.js';
import { messagesProblemsOf } from './validate.js';

/** 一个模块交上来的词表：`unit` 是模块 id（也是键前缀），`messages` 缺省表示这次不参与合并。 */
export interface MessagesContribution {
  readonly unit: string;
  readonly messages?: Dictionaries | undefined;
}

interface MergeState {
  readonly zh: Record<string, string>;
  readonly en: Record<string, string>;
  readonly owner: Map<string, string>;
}

function stateOf(base: Dictionaries): MergeState {
  return {
    zh: { ...base.zh },
    en: { ...base.en },
    owner: new Map<string, string>(Object.keys(base.zh).map((key) => [key, '工作台'])),
  };
}

function assertMessagesValid(unit: string, messages: Dictionaries): void {
  const problems = messagesProblemsOf(unit, messages);
  if (problems.length > 0) throw new Error(`模块 ${unit} 的文案：${problems.join('；')}`);
}

function applyContribution(state: MergeState, item: MessagesContribution): void {
  const messages = item.messages;
  if (messages === undefined) return;
  assertMessagesValid(item.unit, messages);
  const entries = Object.entries(messages.zh);
  for (const [key] of entries) {
    const previous = state.owner.get(key);
    if (previous !== undefined) {
      throw new Error(`文案键冲突：${key} 由 ${previous} 与 ${item.unit} 同时声明`);
    }
  }
  for (const [key, value] of entries) {
    state.owner.set(key, item.unit);
    state.zh[key] = value;
    state.en[key] = messages.en[key] ?? '';
  }
}

function dictionariesOf(state: MergeState): Dictionaries {
  return { zh: state.zh, en: state.en };
}

/** 把各模块的词表合到外壳底座上：键必须以 `<unit>.` 开头、不许撞已有键，违规当场抛错。 */
export function mergeMessages(
  base: Dictionaries,
  contributions: readonly MessagesContribution[],
): Dictionaries {
  const state = stateOf(base);
  for (const item of contributions) applyContribution(state, item);
  return dictionariesOf(state);
}

/** 一条没合进去的贡献：哪个模块 + 为什么被拒（人话原因）。 */
export interface MessagesProblem {
  readonly unit: string;
  readonly reason: string;
}

/** 合并结果：合出来的词表 + 被跳过的贡献；`problems` 为空即全部合上了。 */
export interface MessagesMerge {
  readonly dictionaries: Dictionaries;
  readonly problems: readonly MessagesProblem[];
}

function reasonOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === 'string' ? error : String(error);
}

/** 逐份试合、坏的跳过：一份贡献不合规只记进 `problems`，不影响其余模块与已有词表。 */
export function mergeMessagesSkipping(
  base: Dictionaries,
  contributions: readonly MessagesContribution[],
): MessagesMerge {
  const state = stateOf(base);
  const problems: MessagesProblem[] = [];

  for (const item of contributions) {
    try {
      applyContribution(state, item);
    } catch (error) {
      problems.push({ unit: item.unit, reason: reasonOf(error) });
    }
  }

  return { dictionaries: dictionariesOf(state), problems };
}
