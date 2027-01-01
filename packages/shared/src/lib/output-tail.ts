export interface OutputTailOptions {
  readonly lines: number;
  readonly joiner: string;
  readonly trim?: 'none' | 'text' | 'lines' | 'both' | undefined;
  readonly dropEmpty?: boolean | undefined;
}

export function outputTailOf(text: string | null | undefined, options: OutputTailOptions): string {
  const raw = String(text ?? '');
  const body = options.trim === 'text' || options.trim === 'both' ? raw.trim() : raw;
  const trimmed =
    options.trim === 'lines' || options.trim === 'both'
      ? body.split('\n').map((line) => line.trim())
      : body.split('\n');
  const kept = options.dropEmpty === true ? trimmed.filter((line) => line.trim() !== '') : trimmed;
  return kept.slice(-options.lines).join(options.joiner);
}

export function tailLines(text: string | null | undefined, lines = 6): string {
  return outputTailOf(text, { lines, joiner: '\n', trim: 'text' });
}
