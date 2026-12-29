import type { AgentOptions, AiCapability, AiResult, JsonSchema } from './types.js';


export type AiPart =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'image'; readonly data: Uint8Array; readonly mediaType: string; readonly name?: string };


export interface AiCompleteRequest {
  readonly parts: readonly AiPart[];
  readonly schema?: JsonSchema | undefined;
  readonly model?: { readonly provider?: string; readonly model?: string } | undefined;
  readonly temperature?: number | undefined;
  readonly signal?: AbortSignal | undefined;
  readonly onDelta?: ((chunk: string) => void) | undefined;
}


export interface AiCompleteResult {
  readonly text: string;
  readonly usage?: AiResult['usage'];
  readonly model?: AiResult['model'];
}


export interface AiAgentRequest {
  readonly parts: readonly AiPart[];
  readonly agent: AgentOptions;
  readonly schema?: JsonSchema | undefined;
  readonly model?: { readonly provider?: string; readonly model?: string } | undefined;
  readonly signal?: AbortSignal | undefined;
}


export interface AiAgentResult {
  readonly text: string;
  readonly value?: unknown;
  readonly childId: string;
  readonly stopReason: string;
  readonly turns?: number | undefined;
  readonly toolCalls?: number | undefined;
  readonly usage?: AiResult['usage'];
  readonly model?: AiResult['model'];
}


export interface AiAdapter {
  readonly name: string;
  readonly capabilities: readonly AiCapability[];
  complete(request: AiCompleteRequest): Promise<AiCompleteResult>;
  runAgent?(request: AiAgentRequest): Promise<AiAgentResult>;
}
