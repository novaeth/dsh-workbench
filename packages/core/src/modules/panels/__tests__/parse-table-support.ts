import { panelsParseTable } from '../model/tools/parse-table';

export function parseOf(name: string) {
  const entry = panelsParseTable().get(name);
  if (entry === undefined) throw new Error(`解析表没有 ${name} 的条目`);
  return entry.parse;
}
