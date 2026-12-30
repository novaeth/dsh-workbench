import { describe, expect, it } from 'vitest';
import {
  alwaysShippedGaps,
  auditTree,
  contentFindings,
  coverageFindings,
  looksLikeDevBuild,
  nameFindings,
} from '../release-artifact-rules.mjs';

const readerOf = (table) => (rel) => table[rel];
const filesOf = (table) => Object.keys(table);
const namesOf = (list) => list.map((one) => one.file);

const OK = 'export const ok = 1;\n';
const CLEAN = {
  'client.js': OK,
  'dist/client/client.body.js': OK,
  'dist/client/index.js': OK,
  'dist/host/index.js': OK,
  'dist/board.css': OK,
  'dist/types/app/host.d.ts': OK,
};

describe('release-artifact-rules', () => {
  it('干净目录：M1 / M2 零命中', () => {
    expect(contentFindings(filesOf(CLEAN), readerOf(CLEAN))).toEqual([]);
    expect(nameFindings(filesOf(CLEAN))).toEqual([]);
  });

  it('植入 wbMock 的开发档 ESM：M1 点名', () => {
    const table = { ...CLEAN, 'dist/client/index.js': 'var dev = wbMock ? 1 : 0;\n' };
    expect(namesOf(contentFindings(filesOf(table), readerOf(table)))).toEqual(['dist/client/index.js']);
  });

  it('植入 .wb-mockStrip（大小写不同）：M1 点名', () => {
    const table = { ...CLEAN, 'dist/board.css': '.wb-mockStrip_ab12 { color: red; }\n' };
    expect(namesOf(contentFindings(filesOf(table), readerOf(table)))).toEqual(['dist/board.css']);
  });

  it('植入 dev/MockStrip.d.ts 名字：M2 点名', () => {
    const files = [...filesOf(CLEAN), 'dist/types/dev/MockStrip.d.ts'];
    expect(namesOf(nameFindings(files))).toEqual(['dist/types/dev/MockStrip.d.ts']);
  });

  it('植入 __tests__/*.d.ts 名字：M2 点名', () => {
    const files = [...filesOf(CLEAN), 'dist/types/app/__tests__/host.d.ts'];
    expect(namesOf(nameFindings(files))).toEqual(['dist/types/app/__tests__/host.d.ts']);
  });

  it('出货覆盖：新出货项逃出审计范围 → M3 点名', () => {
    const findings = coverageFindings({ entries: ['client.js', 'dist', 'release'], files: filesOf(CLEAN) });
    expect(namesOf(findings)).toEqual(['release']);
  });

  it('出货覆盖：声明的产物在这棵树里没有 → M3 点名', () => {
    const findings = coverageFindings({ entries: ['client.js', 'dist/missing'], files: filesOf(CLEAN) });
    expect(namesOf(findings)).toEqual(['dist/missing']);
  });

  it('出货覆盖：非产物出货项认得（README / bin / patch）→ M3 零命中', () => {
    const findings = coverageFindings({
      entries: ['README.md', 'bin', 'cordis.patch.yml', 'scripts/seed-profile.sh', 'icon.svg'],
      files: filesOf(CLEAN),
    });
    expect(findings).toEqual([]);
  });

  it('出货覆盖：审计集合缺一份产物 → M3 点名第一份', () => {
    const table = { ...CLEAN, 'dist/client/ghost.js': OK };
    const findings = coverageFindings({
      entries: ['client.js', 'dist'],
      files: filesOf(table),
      audited: ['client.js', 'dist/board.css'],
    });
    expect(namesOf(findings).slice(0, 1)).toEqual(['dist/client/client.body.js']);
  });

  it('植入 dist/assets/fixture-data.json：M1 点名', () => {
    const table = { 'dist/assets/fixture-data.json': '{"wbMock":true,"MockStrip":1}\n' };
    expect(namesOf(contentFindings(filesOf(table), readerOf(table)))).toEqual(['dist/assets/fixture-data.json']);
  });

  it('植入带 sourcesContent 的 dist/client/index.js.map：M1 点名', () => {
    const table = {
      'dist/client/index.js.map': '{"version":3,"sourcesContent":["import {MockStrip} from \\"@/dev/MockStrip\\""]}\n',
    };
    expect(namesOf(contentFindings(filesOf(table), readerOf(table)))).toEqual(['dist/client/index.js.map']);
  });

  it('植入 scripts/seed-profile.sh：M1 点名', () => {
    const table = { 'scripts/seed-profile.sh': '#!/bin/sh\n# wbMock fixture helper\n' };
    expect(namesOf(contentFindings(filesOf(table), readerOf(table)))).toEqual(['scripts/seed-profile.sh']);
  });

  it('植入无后缀 bin/ 与 profile 清单：M1 逐份点名', () => {
    const table = {
      'bin/dsh-workbench': '#!/bin/sh\n# wbMock fixture helper\n',
      'profile/default/hint.txt': 'useFixturePick fixture helper\n',
    };
    expect(namesOf(contentFindings([...filesOf(table), 'cordis.patch.yml'], readerOf(table)))).toEqual([
      'bin/dsh-workbench',
      'profile/default/hint.txt',
    ]);
  });

  it('`.md` 豁免：内容不扫（只过 M2 名字关）', () => {
    const table = {
      'skills/workbench-module-diy/KIT.md': '模块**拿不到** `MockStrip` / `useFixturePick`；`?wbMock=1` 对模块不生效。\n',
    };
    expect(contentFindings(filesOf(table), readerOf(table))).toEqual([]);
  });

  it('二进制件（非法 utf8 字节）：不抛且零命中', () => {
    const text = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0xff, 0xfe, 0x00, 0x01]).toString('utf8');
    const table = { 'dist/assets/logo.png': text };
    expect(contentFindings(filesOf(table), readerOf(table))).toEqual([]);
  });

  it('自证：恒发件不在扫描集 → 点名', () => {
    expect(alwaysShippedGaps(['package.json'], ['client.js', 'dist'])).toEqual(['package.json']);
  });

  it('自证：把恒发件并进扫描集 → 零缺口', () => {
    expect(alwaysShippedGaps(['package.json'], ['client.js', 'dist', 'package.json'])).toEqual([]);
  });

  it('恒发的 package.json 里塞标记：M1 点名', () => {
    const table = { 'package.json': '{"name":"probe","wbVerifierProbe":"wbMock"}\n' };
    expect(namesOf(contentFindings(['package.json'], readerOf(table)))).toEqual(['package.json']);
  });

  it('开发档识别：标记只在 client.js / dist/client/*，宿主产物干净 → 认作开发档', () => {
    const table = {
      'client.js': 'var dev = wbMock ? 1 : 0;\n',
      'dist/client/index.js': OK,
      'dist/host/index.js': OK,
    };
    expect(looksLikeDevBuild({ files: filesOf(table), readText: readerOf(table), m1Files: ['client.js', 'dist/client/index.js'] })).toBe(true);
  });

  it('开发档识别：宿主产物也带标记 → 不认作开发档', () => {
    const table = {
      'client.js': 'var dev = wbMock ? 1 : 0;\n',
      'dist/client/index.js': OK,
      'dist/host/index.js': 'var dev = MockStrip;\n',
    };
    expect(
      looksLikeDevBuild({ files: filesOf(table), readText: readerOf(table), m1Files: ['client.js', 'dist/client/index.js', 'dist/host/index.js'] }),
    ).toBe(false);
  });

  it('auditTree：内存文件表一次点出 M1 / M2 / M3', () => {
    const table = {
      'client.js': OK,
      'dist/client/index.js': 'var dev = wbMock ? 1 : 0;\n',
      'dist/types/dev/MockStrip.d.ts': 'export declare const x: number;\n',
      'dist/host/index.js': OK,
    };
    const findings = auditTree({
      entries: ['client.js', 'dist', 'release'],
      files: filesOf(table),
      readText: readerOf(table),
    });
    expect(findings.map((one) => [one.check, one.file])).toEqual([
      ['M1', 'dist/client/index.js'],
      ['M2', 'dist/types/dev/MockStrip.d.ts'],
      ['M3', 'release'],
    ]);
  });

  it('auditTree：审计集合为空 → M3 点名', () => {
    const findings = auditTree({
      entries: ['README.md'],
      files: ['README.md'],
      readText: () => '',
    });
    expect(findings.map((one) => [one.check, one.reason])).toEqual([['M3', '审计集合是空的（构建没跑？）']]);
  });
});
