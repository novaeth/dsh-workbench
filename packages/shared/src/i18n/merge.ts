import type { Dictionaries } from './index.js';
import { messagesProblemsOf } from './validate.js';

/** 一个模块交上来的词表：`unit` 是模块 id（也是键前缀），`messages` 缺省表示这次不参与合并。 */
export interface MessagesContribution {
  readonly unit: string;
  readonly messages?: Dictionaries | undefined;
}

function assertMessagesValid(unit: string, messages: Dictionaries): void {
  const problems = messagesProblemsOf(unit, messages);
  if (problems.length > 0) throw new Error(`模块 ${unit} 的文案：${problems.join('；')}`);
}

/** 把各模块的词表合到外壳底座上：键必须以 `<unit>.` 开头、不许撞已有键，违规当场抛错。 */
export function mergeMessages(
  base: Dictionaries,
  contributions: readonly MessagesContribution[],
): Dictionaries {
  const zh: Record<string, string> = { ...base.zh };
  const en: Record<string, string> = { ...base.en };
  const owner = new Map<string, string>(Object.keys(base.zh).map((key) => [key, '工作台']));

  for (const item of contributions) {
    const messages = item.messages;
    if (messages === undefined) continue;
    assertMessagesValid(item.unit, messages);

    for (const [key, value] of Object.entries(messages.zh)) {
      const previous = owner.get(key);
      if (previous !== undefined) {
        throw new Error(`文案键冲突：${key} 由 ${previous} 与 ${item.unit} 同时声明`);
      }
      owner.set(key, item.unit);
      zh[key] = value;
      en[key] = messages.en[key] ?? '';
    }
  }

  return { zh, en };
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
  let dictionaries = base;
  const accepted: MessagesContribution[] = [];
  const problems: MessagesProblem[] = [];

  for (const item of contributions) {
    if (item.messages === undefined) continue;
    try {
      dictionaries = mergeMessages(base, [...accepted, item]);
      accepted.push(item);
    } catch (error) {
      problems.push({ unit: item.unit, reason: reasonOf(error) });
    }
  }

  return { dictionaries, problems };
}
