import MarkdownIt from 'markdown-it';

const md = new MarkdownIt({ html: true });

function isClosingFence(line, markup) {
  if (line === undefined) return false;
  const trimmed = line.trim();
  const char = markup[0];
  return trimmed.length >= markup.length && [...trimmed].every((one) => one === char);
}

export function fencedBlocksOf(text) {
  const source = String(text ?? '');
  const lines = source.split('\n');
  const blocks = [];
  const lineIndexes = new Set();
  for (const token of md.parse(source, {})) {
    if (token.type !== 'fence' || token.map === null) continue;
    const [start, end] = token.map;
    const closed = isClosingFence(lines[end - 1], token.markup);
    for (let index = start; index < end; index += 1) lineIndexes.add(index);
    blocks.push({
      start,
      end: end - 1,
      closed,
      info: token.info.trim(),
      lines: lines.slice(start + 1, closed ? end - 1 : end),
    });
  }
  return { lines, blocks, lineIndexes };
}
