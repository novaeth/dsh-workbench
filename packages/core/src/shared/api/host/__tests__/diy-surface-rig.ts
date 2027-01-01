import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ShellCall, ShellReply } from '@dsh-workbench/shared/testing';
import { createFakeShell } from '@dsh-workbench/shared/testing';
import type { SurfaceAnswer, SurfaceRequest, SurfaceRuntime } from '../diy-recon/diy-surface';
import { surfaceAnswerOf } from '../diy-recon/diy-surface';
import { createPublicTypeMemo } from '../diy-recon/diy-types';
import { fakeSeamOf } from '@dsh-workbench/shared/testing';

export interface SurfaceReplies {
  readonly kit?: unknown;
  readonly primitives?: unknown;
}

export interface SurfaceRig {
  readonly root: string;
  readonly commands: readonly string[];
  answer(request: SurfaceRequest): Promise<SurfaceAnswer>;
  dispose(): void;
}

export function scaffoldToolchain(root: string): string {
  const bin = join(root, 'node_modules', '.bin', 'dsh-wb-module');
  mkdirSync(join(root, 'node_modules', '.bin'), { recursive: true });
  writeFileSync(bin, '');
  return bin;
}

export function surfaceRigOf(
  replies: SurfaceReplies | ((call: ShellCall, index: number) => ShellReply) = {},
  options: { readonly toolchain?: boolean } = {},
): SurfaceRig {
  const root = mkdtempSync(join(tmpdir(), 'dsh-wb-surface-'));
  if (options.toolchain !== false) scaffoldToolchain(root);
  const reply =
    typeof replies === 'function'
      ? replies
      : (call: ShellCall) => ({
          stdout: String(call.command).includes('--only primitives')
            ? JSON.stringify(replies.primitives ?? {})
            : JSON.stringify(replies.kit ?? {}),
        });
  const fake = createFakeShell(reply);
  const runtime: SurfaceRuntime = { root, seam: fakeSeamOf(fake.shell), profileDirOf: () => null, typeMemo: createPublicTypeMemo() };
  return {
    root,
    get commands() {
      return fake.calls.map((call) => call.command);
    },
    answer: (request) => surfaceAnswerOf(request, runtime),
    dispose: () => rmSync(root, { recursive: true, force: true }),
  };
}