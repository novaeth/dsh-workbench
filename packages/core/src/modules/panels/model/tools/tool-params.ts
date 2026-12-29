import type { Parsed } from '@dsh-workbench/shared/host-internal';
import { ok, refuse } from '@dsh-workbench/shared/host-internal';

export interface TextParam {
  readonly type: 'string';
  readonly description: string;
}

export interface NumberParam {
  readonly type: 'number';
  readonly description: string;
}

export function textParamOf(description: string): TextParam {
  return { type: 'string', description };
}

export function numberParamOf(description: string): NumberParam {
  return { type: 'number', description };
}

export function boxOf(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function textOf(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

export function numberOr(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function recordOf(raw: unknown): Record<string, unknown> {
  return typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
}

export function argumentTextOf(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  return typeof value === 'string' ? value.trim() : '';
}

export function passParse(raw: unknown): Parsed<unknown> {
  return ok(raw);
}

export function requiredTextParse(
  tool: string,
  key: string,
  hint: string,
): (raw: unknown) => Parsed<unknown> {
  return (raw: unknown): Parsed<unknown> => {
    const record = recordOf(raw);
    return argumentTextOf(record, key) === '' ? refuse(`${tool} 缺少 ${key}（${hint}）。`) : ok(raw);
  };
}
