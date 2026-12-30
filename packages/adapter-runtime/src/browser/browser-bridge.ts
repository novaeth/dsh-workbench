import { type DshHostContext } from '@dsh-workbench/shared/host-internal/base';
import { seamOf } from '@dsh-workbench/shared/host-internal/seam';
import type { BrowserBridgePort, BrowserToolFace } from '@dsh-workbench/shared/host-internal/adapters';
import { opencliCommandOf, opencliResultOf, opencliRuntimeOf, sessionDialectOf } from '../cli/index.js';
import {
  browserSemanticLineOf,
  browserToolFacesOf,
  type BrowserSemanticLine,
} from './browser-command-line.js';

export const OPENCLI_BRAND_ICON = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="opencli-mark" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#00e5a0"/><stop offset="50%" stop-color="#00b4d8"/><stop offset="100%" stop-color="#7b61ff"/></linearGradient></defs><rect width="64" height="64" rx="14" fill="#0a0a0f"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" font-family="monospace" font-weight="700" font-size="28" fill="url(#opencli-mark)">&gt;_</text></svg>',
)}`;

export function opencliBrowserBridge(ctx: DshHostContext): BrowserBridgePort {
  const seam = seamOf(ctx);
  return {
    tools: (): readonly BrowserToolFace[] => browserToolFacesOf(),
    async run(request) {
      if (seam === undefined) throw new Error('本机没有 shell 服务，无法驱动浏览器');
      const command = opencliCommandOf(ctx).command;
      const dialect = sessionDialectOf(opencliRuntimeOf(ctx).report.cli);
      const built: BrowserSemanticLine = browserSemanticLineOf(request, { command, dialect });
      const result = await seam.run({
        command: built.line,
        intent: request.intent,
        timeoutMs: request.timeoutMs,
        env: built.env,
        ...(request.signal === undefined ? {} : { signal: request.signal }),
      });
      return {
        ok: result.exitCode === 0 && !result.timedOut,
        stdout: result.stdout.trim(),
        stderr: result.stderr.trim(),
        exitCode: result.exitCode,
        timedOut: result.timedOut,
        truncated: result.truncated,
        ...(result.aborted ? { aborted: true } : {}),
        value: opencliResultOf(result.stdout),
        ...(built.verb === undefined ? {} : { verb: built.verb }),
        ...(built.args === undefined ? {} : { args: built.args }),
      };
    },
  };
}
