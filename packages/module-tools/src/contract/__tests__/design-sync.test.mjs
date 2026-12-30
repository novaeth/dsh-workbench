import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { DESIGN_FILE, readDesignRecord } from '../design-record.mjs';
import { DEVELOPING_FILE, END_MARK, START_MARK, skeleton } from '../design-docs.mjs';
import {
  applyToDeveloping,
  designCheckOf,
  manifestOf,
  readUserSourceRecord,
  sitesOf,
  syncDesignDocs,
  userSourceOf,
  writeDesign,
  writeUserReadme,
  writeUserSource,
} from '../design-sync.mjs';

const roots = [];

function tempRoot() {
  const root = mkdtempSync(join(tmpdir(), 'wb-design-sync-'));
  roots.push(root);
  return root;
}

afterEach(() => {
  while (roots.length > 0) rmSync(roots.pop(), { recursive: true, force: true });
});

const MANIFEST = {
  name: '@t/module-demo',
  dsh: { workbench: { unit: 'demo', title: { zh: '演示' }, tools: [] } },
};

function writeManifest(root, manifest = MANIFEST) {
  writeFileSync(join(root, 'package.json'), JSON.stringify(manifest, null, 2));
}

function sampleDesign() {
  return { ...skeleton(MANIFEST), oneLine: '一句话说明' };
}

describe('applyToDeveloping', () => {
  it('没有 DEVELOPING.md 时新建，标题取清单名，带首尾标记', () => {
    const root = tempRoot();
    writeManifest(root);
    expect(applyToDeveloping(root, 'BODY')).toBe('created');
    const content = readFileSync(join(root, DEVELOPING_FILE), 'utf8');
    expect(content).toContain('# @t/module-demo · 作者文档');
    expect(content).toContain(`${START_MARK}\nBODY\n${END_MARK}`);
  });

  it('已有标记时原地替换，内容一样回 same', () => {
    const root = tempRoot();
    writeManifest(root);
    writeFileSync(join(root, DEVELOPING_FILE), `# 作者文档\n\n${START_MARK}\n旧\n${END_MARK}\n`);
    expect(applyToDeveloping(root, '新')).toBe('updated');
    expect(readFileSync(join(root, DEVELOPING_FILE), 'utf8')).toContain(`${START_MARK}\n新\n${END_MARK}`);
    expect(applyToDeveloping(root, '新')).toBe('same');
  });

  it('没有标记但有「需求底稿」一节时插到那一节末尾', () => {
    const root = tempRoot();
    writeManifest(root);
    writeFileSync(join(root, DEVELOPING_FILE), '# 作者文档\n\n## 需求底稿\n\n旧内容\n\n## 其他\n\n其他内容\n');
    expect(applyToDeveloping(root, 'NEW')).toBe('inserted');
    const content = readFileSync(join(root, DEVELOPING_FILE), 'utf8');
    expect(content).toContain(`旧内容\n\n${START_MARK}\nNEW\n${END_MARK}\n\n## 其他`);
  });

  it('既没标记也没需求底稿时追加到末尾', () => {
    const root = tempRoot();
    writeManifest(root);
    writeFileSync(join(root, DEVELOPING_FILE), '# 作者文档\n\n正文\n');
    expect(applyToDeveloping(root, 'NEW')).toBe('inserted');
    expect(readFileSync(join(root, DEVELOPING_FILE), 'utf8')).toContain(`正文\n\n${START_MARK}\nNEW\n${END_MARK}\n`);
  });
});

describe('writeUserReadme', () => {
  it('按 source 新建、相同回 same、改了回 updated', () => {
    const root = tempRoot();
    const source = { title: '演示', summary: '一句话说明' };
    expect(writeUserReadme(root, source)).toBe('created');
    expect(readFileSync(join(root, 'README.md'), 'utf8')).toContain('# 演示');
    expect(writeUserReadme(root, source)).toBe('same');
    expect(writeUserReadme(root, { ...source, summary: '改过了' })).toBe('updated');
  });
});

describe('design / readme 记录的读写', () => {
  it('writeDesign 落盘为缩进 JSON，readDesignRecord 能读回；缺失与坏 JSON 各有状态', () => {
    const root = tempRoot();
    expect(readDesignRecord(root)).toEqual({ ok: true, value: undefined });
    const design = { acceptance: [] };
    writeDesign(root, design);
    expect(readFileSync(join(root, DESIGN_FILE), 'utf8')).toBe(`${JSON.stringify(design, null, 2)}\n`);
    expect(readDesignRecord(root)).toEqual({ ok: true, value: design });

    writeFileSync(join(root, DESIGN_FILE), '{ bad');
    const bad = readDesignRecord(root);
    expect(bad.ok).toBe(false);
    expect(bad.problem.length).toBeGreaterThan(0);
  });

  it('writeUserSource 落盘；readUserSourceRecord 区分缺失、非对象与坏 JSON', () => {
    const root = tempRoot();
    expect(readUserSourceRecord(root)).toEqual({ ok: true, value: undefined });
    writeUserSource(root, { title: '演示' });
    expect(readFileSync(join(root, 'readme.json'), 'utf8')).toBe(`${JSON.stringify({ title: '演示' }, null, 2)}\n`);
    expect(readUserSourceRecord(root)).toEqual({ ok: true, value: { title: '演示' } });

    writeFileSync(join(root, 'readme.json'), '123');
    expect(readUserSourceRecord(root)).toEqual({ ok: true, value: undefined });

    writeFileSync(join(root, 'readme.json'), 'null');
    expect(readUserSourceRecord(root)).toEqual({ ok: true, value: undefined });

    writeFileSync(join(root, 'readme.json'), '{ bad');
    const bad = readUserSourceRecord(root);
    expect(bad.ok).toBe(false);
    expect(bad.problem.length).toBeGreaterThan(0);
  });
});

describe('userSourceOf', () => {
  it('用清单里的卡片标题与设计记录的一句话生成骨架', () => {
    const root = tempRoot();
    writeManifest(root);
    const source = userSourceOf(root, MANIFEST, sampleDesign());
    expect(source.title).toBe('演示');
    expect(source.summary).toBe('一句话说明');
    expect(source.shots.map((one) => one.kind)).toEqual(['card']);
  });

  it('清单没有标题时回退清单名，再回退设计记录里的 name', () => {
    const root = tempRoot();
    const bare = { name: '@t/module-demo', dsh: { workbench: { unit: 'demo', tools: [] } } };
    expect(userSourceOf(root, bare, sampleDesign()).title).toBe('@t/module-demo');
    expect(userSourceOf(root, {}, { ...sampleDesign(), name: '设计名' }).title).toBe('设计名');
  });
});

describe('syncDesignDocs', () => {
  it('设计或文案缺失、坏 JSON 时回 ok:false 并说明原因', () => {
    const root = tempRoot();
    expect(syncDesignDocs(root)).toEqual({ ok: false, problem: '没有 design.json —— 请先运行 dsh-wb-module design init' });

    writeFileSync(join(root, DESIGN_FILE), '{ bad');
    const badDesign = syncDesignDocs(root);
    expect(badDesign.ok).toBe(false);
    expect(badDesign.problem).toContain('design.json 不是合法 JSON');

    writeDesign(root, sampleDesign());
    writeFileSync(join(root, 'readme.json'), '{ bad');
    const badSource = syncDesignDocs(root);
    expect(badSource.ok).toBe(false);
    expect(badSource.problem).toContain('readme.json 不是合法 JSON');
  });

  it('一次动作写 DEVELOPING 段与 README，第二次回 same，改了设计回 updated', () => {
    const root = tempRoot();
    writeManifest(root);
    const design = sampleDesign();
    writeDesign(root, design);
    writeUserSource(root, { title: '演示', summary: '一句话说明' });

    expect(syncDesignDocs(root)).toEqual({ ok: true, developing: 'created', readme: 'created' });
    const developing = readFileSync(join(root, DEVELOPING_FILE), 'utf8');
    expect(developing).toContain(START_MARK);
    expect(developing).toContain('### 表 1 面板');
    expect(readFileSync(join(root, 'README.md'), 'utf8')).toContain('# 演示');

    expect(syncDesignDocs(root)).toEqual({ ok: true, developing: 'same', readme: 'same' });

    writeDesign(root, { ...design, panel: [{ cell: '新卡片', conclusion: '新结论', link: '' }] });
    expect(syncDesignDocs(root)).toEqual({ ok: true, developing: 'updated', readme: 'same' });
    expect(readFileSync(join(root, DEVELOPING_FILE), 'utf8')).toContain('新卡片');
  });

  it('没有 readme.json 时照样同步 DEVELOPING，README 回 skipped', () => {
    const root = tempRoot();
    writeManifest(root);
    writeDesign(root, sampleDesign());
    expect(syncDesignDocs(root)).toEqual({ ok: true, developing: 'created', readme: 'skipped' });
    expect(existsSync(join(root, 'README.md'))).toBe(false);
  });
});

describe('sitesOf', () => {
  it('没有 dsh.workbench 或声明不合法时回 undefined', () => {
    const root = tempRoot();
    writeManifest(root);
    expect(sitesOf(root)).toBeUndefined();

    writeManifest(root, { name: '@t/module-demo', dsh: { workbench: { apiVersion: 1 } } });
    expect(sitesOf(root)).toBeUndefined();
  });

  it('合法声明且没写 sites 时回 undefined，写了就取清单里那份', () => {
    const root = tempRoot();
    const workbench = {
      apiVersion: 3,
      unit: 'demo',
      title: { zh: '演示', en: 'Demo' },
      card: null,
      tools: [{ name: 'demo_run', writes: false, key: 'run' }],
      host: { inject: [] },
    };
    writeManifest(root, { name: '@t/module-demo', dsh: { workbench } });
    expect(sitesOf(root)).toBeUndefined();

    const sites = { oa: { origin: 'https://oa.example.com' } };
    writeManifest(root, { name: '@t/module-demo', dsh: { workbench: { ...workbench, host: { inject: [], sites } } } });
    expect(sitesOf(root)).toEqual(sites);
  });
});

describe('designCheckOf', () => {
  it('缺失与坏 JSON 各有状态', () => {
    const root = tempRoot();
    expect(designCheckOf(root)).toEqual({ state: 'missing-design' });

    writeFileSync(join(root, DESIGN_FILE), '{ bad');
    const bad = designCheckOf(root);
    expect(bad.state).toBe('bad-design');
    expect(bad.problem.length).toBeGreaterThan(0);
  });

  it('骨架态：空格非零、两份文档都还没生成、计数对得上', () => {
    const root = tempRoot();
    writeManifest(root);
    writeDesign(root, skeleton(MANIFEST));
    const report = designCheckOf(root);
    expect(report.state).toBe('checked');
    expect(report.developing).toBe('');
    expect(report.fresh).toBe(false);
    expect(report.userFresh).toBe(false);
    expect(report.cells.length).toBeGreaterThan(0);
    expect(report.warnings).toEqual([]);
    expect(report.copyProblems).toContain(
      '没有 readme.json —— 请先运行 dsh-wb-module design init 或 design migrate',
    );
    expect(report.counts).toEqual({
      panel: 1,
      config: 0,
      capabilities: 0,
      linkage: 1,
      accepted: 0,
      acceptance: 1,
    });
  });

  it('同步两份文档后 fresh / userFresh 为 true；验收按 checked 计数', () => {
    const root = tempRoot();
    writeManifest(root);
    const design = sampleDesign();
    design.acceptance = [
      { step: '打开卡片', checked: true },
      { step: '关闭卡片', checked: false },
    ];
    writeDesign(root, design);
    writeUserSource(root, userSourceOf(root, manifestOf(root), design));
    syncDesignDocs(root);

    const report = designCheckOf(root);
    expect(report.state).toBe('checked');
    expect(report.fresh).toBe(true);
    expect(report.userFresh).toBe(true);
    expect(report.counts.accepted).toBe(1);
    expect(report.counts.acceptance).toBe(2);
    expect(report.developing.length).toBeGreaterThan(0);
  });

  it('readme.json 坏掉时回 bad-source，不抛不退出', () => {
    const root = tempRoot();
    writeDesign(root, sampleDesign());
    writeFileSync(join(root, 'readme.json'), '{ bad');
    const report = designCheckOf(root);
    expect(report.state).toBe('bad-source');
    expect(report.problem.length).toBeGreaterThan(0);
  });

  it('清单声明不合法时把第一条声明问题放在空格列表最前', () => {
    const root = tempRoot();
    writeManifest(root, { name: '@t/module-demo', dsh: { workbench: { apiVersion: 1 } } });
    writeDesign(root, sampleDesign());
    const report = designCheckOf(root);
    expect(report.state).toBe('checked');
    expect(report.cells[0].startsWith('清单 dsh.workbench（')).toBe(true);
  });
});
