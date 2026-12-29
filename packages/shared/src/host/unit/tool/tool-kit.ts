import type { ToolOutputDefinition, ToolRunContext } from '../../../contract/unit/module-context.js';
import type { ContentBlock } from '@deepseek-ai/dsh-llm';

export function sessionWorkspace(exec: ToolRunContext | undefined): string | null {
  const cwd = exec?.agent?.session?.header?.cwd;
  return typeof cwd === 'string' && cwd.trim() !== '' ? cwd.trim() : null;
}

export function sessionIdOfAgent(agent: unknown): string | null {
  if (typeof agent !== 'object' || agent === null) return null;
  const session = (agent as { readonly session?: unknown }).session;
  if (typeof session !== 'object' || session === null) return null;
  const id = (session as { readonly id?: unknown }).id;
  return typeof id === 'string' && id.trim() !== '' ? id.trim() : null;
}

export function sessionIdOf(exec: ToolRunContext | undefined): string | null {
  return sessionIdOfAgent(exec?.agent);
}

export function textOutput(text: string): ContentBlock[] {
  return [{ type: 'text', text }];
}

export function textRender(_args: unknown, value: unknown): ContentBlock[] {
  const text = (value as { text?: unknown } | null)?.text;
  return textOutput(typeof text === 'string' ? text : JSON.stringify(value));
}

export const TEXT_OUTPUT: ToolOutputDefinition = {
  schema: { type: 'object', properties: {}, additionalProperties: true },
  render: textRender,
};

export function jsonText(value: unknown): string {
  return JSON.stringify(value);
}
