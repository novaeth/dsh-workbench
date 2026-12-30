import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type {
  CommandReader,
  CommandRequest,
  CommandResult,
} from '@dsh-workbench/shared';
import { quoteShellArg } from '@dsh-workbench/shared/host-internal/platform';
import { writeTextFile } from '@dsh-workbench/shared/host-internal/runtime';
import { noWrite, type Seam, type SeamSource } from '@dsh-workbench/shared/host-internal/seam';

export interface CommandReaderOptions {
  readonly seam: Seam;
  readonly tmpRoot?: string | undefined;
  readonly source?: SeamSource | undefined;
}

interface TempFiles {
  readonly dir: string;
  readonly paths: readonly string[];
}

function quoteAll(argv: readonly string[]): string {
  return argv.map((arg) => quoteShellArg(arg)).join(' ');
}

function writeFiles(request: CommandRequest, tmpRoot: string): TempFiles | undefined {
  if (request.files === undefined || request.files.length === 0) return undefined;
  const dir = mkdtempSync(join(tmpRoot, 'dsh-wb-command-'));
  const paths = request.files.map((file, index) => {
    const suffix = file.suffix === undefined || file.suffix === '' ? '' : `.${file.suffix}`;
    const path = join(dir, `file-${String(index)}${suffix}`);
    writeTextFile(path, file.content);
    return path;
  });
  return { dir, paths };
}

export function createCommandReader(options: CommandReaderOptions): CommandReader {
  const { seam, source } = options;
  const tmpRoot = options.tmpRoot ?? tmpdir();

  return {
    async run(request: CommandRequest): Promise<CommandResult> {
      let temp: TempFiles | undefined;
      try {
        temp = writeFiles(request, tmpRoot);
        const argv = [...request.argv];
        if (temp !== undefined && request.appendFileArgs !== undefined) {
          for (const path of temp.paths) argv.push(request.appendFileArgs, path);
        }
        const result = await seam.run({
          command: quoteAll(argv),
          intent: noWrite(),
          ...(source === undefined ? {} : { source }),
          ...(request.timeoutMs === undefined ? {} : { timeoutMs: request.timeoutMs }),
          ...(request.cwd === undefined ? {} : { workdir: request.cwd }),
          ...(request.env === undefined ? {} : { env: request.env }),
        });
        return {
          stdout: result.stdout,
          stderr: result.stderr,
          exitCode: result.exitCode ?? -1,
          timedOut: result.timedOut,
          truncated: result.truncated,
          filePaths: temp?.paths ?? [],
        };
      } catch (error) {
        return {
          stdout: '',
          stderr: String(error),
          exitCode: -1,
          timedOut: false,
          truncated: false,
          filePaths: temp?.paths ?? [],
          error: String(error),
        };
      } finally {
        if (temp !== undefined) rmSync(temp.dir, { recursive: true, force: true });
      }
    },
  };
}
