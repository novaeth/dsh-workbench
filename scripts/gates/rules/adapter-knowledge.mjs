import { join } from 'node:path';
import { ROOT, SHARED_SRC, WORKBENCH_SRC, read, relOf, walkCode } from '../lib.mjs';
import { finding, inProbe, verdictOf, withGate } from './common.mjs';

export const ADAPTER_KNOWLEDGE_MARKS = [
  {
    pattern: /opencli/i,
    text: '出现适配器名 / 包名 / 环境变量',
    fix: '把适配器知识移回适配器层，工作台经浏览器桥、RuntimeProfile 或命令面契约取',
  },
  {
    pattern: /@jackwener\//i,
    text: '出现适配器 npm scope',
    fix: '包名归适配器层，shared / core 不写具体包名',
  },
  {
    pattern: /cli-manifest/i,
    text: '出现适配器清单文件名',
    fix: '清单读取归适配器层，工作台只拿解析后的端口数据',
  },
  {
    pattern: /['"`]--(?:window|tab)\b/,
    text: '出现浏览器命令旗标',
    fix: '旗标拼装归浏览器桥适配器，工作台只传语义窗口与 tab',
  },
  {
    pattern: /\[\s*['"]browser['"]\s*,/,
    text: '出现浏览器命令字面量',
    fix: '浏览器命令机制归浏览器桥适配器，工作台只调用 BrowserBridgePort',
  },
];

export function adapterKnowledgeFindings(files, base) {
  const findings = [];
  for (const file of files) {
    const rel = relOf(file, base).split('\\').join('/');
    const source = read(file);
    for (const mark of ADAPTER_KNOWLEDGE_MARKS) {
      const pattern = new RegExp(
        mark.pattern.source,
        mark.pattern.flags.includes('g') ? mark.pattern.flags : `${mark.pattern.flags}g`,
      );
      const seen = new Set();
      for (const match of source.matchAll(pattern)) {
        const line = source.slice(0, match.index ?? 0).split('\n').length;
        if (seen.has(line)) continue;
        seen.add(line);
        findings.push(finding(rel, line, mark.text, mark.fix));
      }
    }
  }
  return findings;
}

export function dataReaderFindings(hasPort) {
  return hasPort
    ? []
    : [finding('packages/shared/src/contract/readers/data.ts', 1, '缺 DataReader 端口', '先落 contract/readers/data.ts，再把外部读收口')];
}

export const adapterKnowledgeGates = {
  'WB-A2': withGate(() => {
      const hasPort = walkCode(join(SHARED_SRC, 'contract')).some((file) =>
        /\b(?:interface|type)\s+DataReader\b/.test(read(file)),
      );
      const findings = dataReaderFindings(hasPort);
      return verdictOf(findings, 'DataReader 端口在场');
    }, () => {
      return dataReaderFindings(false).length === 1;
    }),
  'WB-A3': withGate(() => {
      const findings = adapterKnowledgeFindings([...walkCode(SHARED_SRC), ...walkCode(WORKBENCH_SRC)], ROOT);
      return verdictOf(findings, 'shared / core 只有工作台契约词汇');
    }, () => {
      return inProbe(
        {
          'shared/src/a.ts': "export const name = 'opencli';\n",
          'shared/src/b.ts': "export const pkg = '@jackwener/' + 'opencli';\n",
          'shared/src/c.ts': "export const manifest = 'cli-manifest.json';\n",
          'core/src/d.ts': "export const win = '--window';\nexport const tab = '--tab';\n",
          'core/src/e.ts': "export const argv = [\n  'browser',\n  'x',\n];\n",
          'core/src/f.ts': "export const kind = 'browser';\n",
        },
        ({ tmp, at }) => {
          const found = adapterKnowledgeFindings(
            [
              at('shared/src/a.ts'),
              at('shared/src/b.ts'),
              at('shared/src/c.ts'),
              at('core/src/d.ts'),
              at('core/src/e.ts'),
              at('core/src/f.ts'),
            ],
            tmp,
          );
          return found.length === 7 && new Set(found.map((one) => one.text)).size === 5;
        },
      );
    }),
};

