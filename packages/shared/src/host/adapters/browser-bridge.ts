import type { WriteIntent } from '../seam/intent.js';

export const BROWSER_TOOL_KINDS = [
  'state',
  'html',
  'find',
  'click',
  'hover',
  'type',
  'fill',
  'keys',
  'scroll',
  'wait',
  'eval',
  'screenshot',
  'network',
  'dialog',
] as const;

export type BrowserToolKind = (typeof BROWSER_TOOL_KINDS)[number];

export type BrowserWindowMode = 'background' | 'foreground';

export type BrowserBridgeOp =
  | { readonly kind: 'bind' }
  | { readonly kind: 'eval'; readonly script: string }
  | { readonly kind: 'open'; readonly url: string; readonly newTab?: boolean | undefined }
  | { readonly kind: 'url' }
  | { readonly kind: 'tabs' }
  | { readonly kind: 'close-tab'; readonly tab: string }
  | { readonly kind: 'close' }
  | { readonly kind: 'network-watch' }
  | { readonly kind: 'network-read' }
  | {
      readonly kind: 'tool';
      readonly tool: BrowserToolKind;
      readonly args: readonly string[];
      readonly card?: string | undefined;
      readonly file?: string | undefined;
    };

export interface BrowserBridgeRequest {
  readonly op: BrowserBridgeOp;
  readonly session: string;
  readonly window: BrowserWindowMode;
  readonly tab?: string | undefined;
  readonly timeoutMs: number;
  readonly intent: WriteIntent;
  readonly signal?: AbortSignal | undefined;
}

export interface BrowserBridgeResult {
  readonly ok: boolean;
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number | null;
  readonly timedOut: boolean;
  readonly truncated: boolean;
  readonly aborted?: boolean | undefined;
  readonly value?: unknown;
  readonly verb?: string | undefined;
  readonly args?: readonly string[] | undefined;
}

export interface BrowserToolFace {
  readonly kind: BrowserToolKind;
  readonly argsHelp: string;
}

export interface BrowserBridgeCapabilities {
  readonly tools: boolean;
  readonly record: boolean;
}

export interface BrowserBridgePort {
  tools(): readonly BrowserToolFace[];
  run(request: BrowserBridgeRequest): Promise<BrowserBridgeResult>;
  capabilities?(): BrowserBridgeCapabilities;
}
