/** 一条「去哪看」的链接：流程步骤、长任务阶段或行尾都能挂。 */
export interface PresentationLink {
  readonly href: string;
  readonly text: string;
}

/** 一件产出：名字、去哪取（http(s) 或站内绝对路径）、摘要与一句补充。 */
export interface PresentationArtifact {
  readonly text: string;
  readonly href?: string | undefined;
  readonly sha?: string | undefined;
  readonly meta?: string | undefined;
}

/** 人工干预节点里的一个动作：打开一个地址，或复制一段文字。 */
export type PresentationInterventionAction =
  | { readonly kind: 'open-url'; readonly url: string; readonly label?: string | undefined }
  | { readonly kind: 'copy'; readonly text: string; readonly label?: string | undefined };

/** 人工干预节点里的一项结构化回执。 */
export interface PresentationInterventionField {
  readonly key: string;
  readonly label: string;
  readonly kind?: 'text' | 'secret' | undefined;
  readonly placeholder?: string | undefined;
  readonly required?: boolean | undefined;
}

/** 一轮「要人处理」：标题、为什么、去哪做、要填什么。 */
export interface PresentationIntervention {
  readonly title: string;
  readonly hint?: string | undefined;
  readonly actions?: readonly PresentationInterventionAction[] | undefined;
  readonly fields?: readonly PresentationInterventionField[] | undefined;
  readonly submitLabel?: string | undefined;
}

/** 这一轮干预有没有给出可执行的东西：一句原因、一个动作或一项回执字段，至少一样。 */
export function interventionHasBody(intervention: {
  readonly hint?: string | undefined;
  readonly actions?: readonly unknown[] | undefined;
  readonly fields?: readonly unknown[] | undefined;
}): boolean {
  if ((intervention.hint ?? '').trim() !== '') return true;
  if ((intervention.actions ?? []).length > 0) return true;
  return (intervention.fields ?? []).length > 0;
}

export function assertInterventionHasBody(intervention: {
  readonly hint?: string | undefined;
  readonly actions?: readonly unknown[] | undefined;
  readonly fields?: readonly unknown[] | undefined;
}): void {
  if (!interventionHasBody(intervention)) {
    throw new Error('要人处理时至少要给 hint、actions、fields 之一，否则人没法处理');
  }
}

export function missingRequiredFieldsOf(
  fields: readonly PresentationInterventionField[],
  values: Readonly<Record<string, string>>,
): readonly PresentationInterventionField[] {
  return fields.filter((field) => field.required === true && (values[field.key] ?? '').trim() === '');
}

export function answerValuesOf(
  fields: readonly PresentationInterventionField[],
  values: Readonly<Record<string, string>>,
  mode: 'touched' | 'complete',
): Record<string, string> {
  if (mode === 'touched') return { ...values };
  const out: Record<string, string> = {};
  for (const field of fields) out[field.key] = values[field.key] ?? '';
  return out;
}
