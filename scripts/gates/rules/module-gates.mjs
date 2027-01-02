import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, posix, relative } from 'node:path';
import { misplacedTests } from '../../arch/rules/tests-in-folders.mjs';
import {
  componentImportFindingsOf,
  modelImportFindingsOf,
  protocolDeclarationsOf,
} from '../../../packages/module-tools/src/support/module-rules.mjs';
import { moduleDeclarationProblemsOf } from '../../../packages/module-tools/src/support/module-manifest.mjs';
import { ROOT, WORKBENCH_SRC, importsOf, missingModelTests, moduleSources, read } from '../lib.mjs';
import { finding, inProbe, isSharedHostSpec, tempImportTest, verdictOf, withGate } from './common.mjs';

export const CORE_PKG = join(ROOT, 'packages/core/package.json');
export const CORE_CONTRACT = join(WORKBENCH_SRC, 'kernel/contract/index.ts');
const TEST_SCAN_ROOTS = [join(ROOT, 'packages'), join(ROOT, 'scripts')];
const TEST_SCAN_SKIP = new Set(['node_modules', 'dist', 'coverage', 'site-dist', '.git', '.verify']);

function repoFiles() {
  const out = [];
  const visit = (here) => {
    for (const entry of readdirSync(here, { withFileTypes: true })) {
      if (TEST_SCAN_SKIP.has(entry.name)) continue;
      const full = join(here, entry.name);
      if (entry.isDirectory()) {
        visit(full);
        continue;
      }
      out.push(relative(ROOT, full).split('\\').join('/'));
    }
  };
  for (const base of TEST_SCAN_ROOTS) visit(base);
  return out;
}

function moduleFindingsOf(visit) {
  const findings = [];
  for (const file of moduleSources()) {
    const rel = relative(ROOT, file).split('\\').join('/');
    visit(file, rel, findings);
  }
  return findings;
}

export function contractEntryFindings(contractExists, pkg, faces) {
  const findings = [];
  if (!contractExists) {
    findings.push(finding('packages/core/src/kernel/contract/index.ts', 1, '缺 core/contract 入口', '新增 type-only 入口并 build-types 出货'));
  }
  if (pkg.exports?.['./contract'] === undefined) {
    findings.push(finding('packages/core/package.json', 1, 'exports 没有 ./contract', '加 type-only 导出'));
  }
  if (findings.length === 0) {
    for (const file of faces) {
      const rel = relative(ROOT, file).split('\\').join('/');
      if (!importsOf(read(file)).some((one) => one.spec === '@dsh-workbench/core/contract')) {
        findings.push(finding(rel, 1, '面没有从 core/contract 取类型', '改 import type'));
      }
    }
  }
  return findings;
}

export function modulePackages() {
  const out = [];
  const dir = join(ROOT, 'packages');
  for (const entry of readdirSync(dir)) {
    const file = join(dir, entry, 'package.json');
    if (!existsSync(file)) continue;
    const pkg = JSON.parse(read(file));
    if (pkg.dsh?.workbench === undefined) continue;
    out.push({ dir: join(dir, entry), pkg });
  }
  return out;
}

export function moduleRuleRelOf(rel) {
  const index = rel.indexOf('/src/');
  return index === -1 ? rel : rel.slice(index + 1);
}

export function moduleImportFindingsOf(findingsOf, messageOf, hintOf) {
  const findings = [];
  for (const file of moduleSources()) {
    const rel = relative(ROOT, file).split('\\').join('/');
    for (const imported of findingsOf(moduleRuleRelOf(rel), importsOf(read(file)))) {
      findings.push(finding(rel, imported.line, messageOf(imported), hintOf));
    }
  }
  return findings;
}

export function moduleManifestFindings(pkg, dir) {
  const findings = [];
  const manifestRel = relative(ROOT, join(dir, 'package.json')).split('\\').join('/');
  const workbench = pkg.dsh?.workbench;
  if (workbench !== undefined && (typeof workbench.unit !== 'string' || workbench.unit === '')) {
    findings.push(finding(manifestRel, 1, 'dsh.workbench.unit 缺失', '补单元 id'));
  }
  if (workbench !== undefined) {
    for (const problem of moduleDeclarationProblemsOf(pkg.name ?? manifestRel, workbench)) {
      findings.push(finding(manifestRel, 1, problem, '按 dsh.workbench 协议修正清单字段'));
    }
  }
  const faces = pkg.dsh?.workbenchFaces ?? {};
  for (const side of ['host', 'client']) {
    const faceRel = faces[side];
    if (typeof faceRel !== 'string' || !existsSync(join(dir, faceRel))) {
      findings.push(finding(manifestRel, 1, `workbenchFaces.${side} 不存在`, `补 ${side} 面文件`));
    }
  }
  return findings;
}

export function moduleImportSelfTestOf(rel, findingsOf, source, expected) {
  const moduleRel = moduleRuleRelOf(rel);
  return moduleRel === expected && findingsOf(moduleRel, importsOf(source)).length === 1;
}

const LAYOUT_TEST_FILE = /\.(?:test|spec)\.[cm]?[jt]sx?(?:\.tpl)?$/;

function layoutParentOf(rel) {
  const match = /^(packages\/core\/src\/app\/layouts\/[^/]+)\/__tests__\//.exec(rel);
  return match === null ? undefined : match[1];
}

function relativeRefsOf(source) {
  const refs = importsOf(source)
    .filter((one) => one.spec.startsWith('.'))
    .map((one) => ({ spec: one.spec, line: one.line }));
  const pattern = /(?:vi\.mock|vi\.doMock|vi\.importActual|new URL)\(\s*['"](\.[^'"]*)['"]/g;
  for (const match of source.matchAll(pattern)) {
    const line = source.slice(0, match.index).split('\n').length;
    refs.push({ spec: match[1], line });
  }
  return refs;
}

export function residingTestFindingsOf(records) {
  const findings = [];
  for (const { rel, source } of records) {
    if (!LAYOUT_TEST_FILE.test(rel)) continue;
    const parent = layoutParentOf(rel);
    if (parent === undefined) continue;
    const refs = relativeRefsOf(source);
    if (refs.length === 0) continue;
    const inside = refs.some((one) => {
      const target = posix.normalize(posix.join(posix.dirname(rel), one.spec));
      return target === parent || target.startsWith(`${parent}/`);
    });
    if (inside) continue;
    findings.push({
      rel,
      line: refs[0].line,
      parent,
      text: `测试寄居：没有 import 父目录下的源码（${parent}）`,
      hint: '挪到被测域的 __tests__/，相对路径的 import 各退一级',
    });
  }
  return findings;
}

export const moduleGates = {
  'MOD-C1': withGate(() => {
      const faces = moduleSources().filter((file) => /\/src\/(?:host\.ts|client\.tsx)(?:\.tpl)?$/.test(file));
      return verdictOf(contractEntryFindings(existsSync(CORE_CONTRACT), JSON.parse(read(CORE_PKG)), faces), '协议入口唯一');
    }, () => {
      return contractEntryFindings(false, { exports: {} }, []).length === 2;
    }),
  'MOD-C2': withGate(() => {
      const findings = [];
      for (const file of moduleSources()) {
        if (!/\/src\/.*\.(?:ts|tsx|tpl)$/.test(file)) continue;
        const rel = relative(ROOT, file).split('\\').join('/');
        for (const decl of protocolDeclarationsOf(read(file))) {
          findings.push(finding(rel, decl.line, `本地声明 ${decl.name}`, '删掉，改 import type from @dsh-workbench/core/contract'));
        }
      }
      return verdictOf(findings, '模块协议只有一处');
    }, () => {
      return protocolDeclarationsOf('interface UnitModuleFace {}').length > 0;
    }),
  'MOD-C3': withGate(() =>
      verdictOf(moduleFindingsOf((file, rel, findings) => {
        for (const imported of importsOf(read(file))) {
          if (imported.spec !== '@dsh-workbench/core/contract' || imported.typeOnly) continue;
          findings.push(finding(rel, imported.line, '运行期 import 了 contract', '改成 import type'));
        }
      }), '契约 import 都是类型'), () => {
      const runtime = importsOf("import { X } from '@dsh-workbench/core/contract';\n");
      const typed = importsOf("import { type X } from '@dsh-workbench/core/contract';\n");
      return runtime.length === 1 && runtime[0].typeOnly === false && typed.length === 1 && typed[0].typeOnly === true;
    }),
  'MOD-M1': withGate(() => {
      const findings = missingModelTests(moduleSources()).map((rel) =>
        finding(rel, 1, 'model 没有配对测试', '加 src/model/__tests__/model.test.ts；不要用空断言凑覆盖率'),
      );
      return verdictOf(findings, 'model 都有测试');
    }, () => {
      return inProbe({ 'src/model/probe.ts': 'export const probe = 1;\n' }, ({ tmp, at }) => {
        const missing = missingModelTests([at('src/model/probe.ts')], tmp).length;
        const nested = at('src/model/__tests__/probe.test.ts');
        mkdirSync(dirname(nested), { recursive: true });
        writeFileSync(nested, '');
        return missing === 1 && missingModelTests([at('src/model/probe.ts')], tmp).length === 0;
      });
    }),
  'TEST-1': withGate(() => {
      const files = repoFiles();
      const findings = misplacedTests(files).map((rel) =>
        finding(rel, 1, '测试文件不在 __tests__ 目录里', '挪进同目录的 __tests__/，相对路径的 import 各退一级'),
      );
      const layoutTests = files.filter((rel) => layoutParentOf(rel) !== undefined && LAYOUT_TEST_FILE.test(rel));
      for (const one of residingTestFindingsOf(layoutTests.map((rel) => ({ rel, source: read(join(ROOT, rel)) })))) {
        findings.push(finding(one.rel, one.line, one.text, one.hint));
      }
      return verdictOf(findings, '测试文件都在 __tests__ 里，且引用父目录源码');
    }, () => {
      const home = 'packages/core/src/app/layouts/market/__tests__';
      const records = [
        { rel: `${home}/away.test.ts`, source: "import { x } from '../../rightbar/x';\n" },
        { rel: `${home}/own.test.ts`, source: "import { x } from '../market-rows/market-rows';\n" },
        { rel: `${home}/copy.test.ts`, source: "import { dictionaries } from '@dsh-workbench/shared';\n" },
        { rel: `${home}/url-away.test.ts`, source: "const css = new URL('../../rightbar/x.css', import.meta.url);\n" },
        { rel: `${home}/url-own.test.ts`, source: "const base = new URL('../', import.meta.url);\n" },
      ];
      const flagged = residingTestFindingsOf(records).map((one) => one.rel.split('/').pop());
      const misplaced = misplacedTests(['src/a/b.test.ts', 'src/a/__tests__/b.test.ts']).length === 1;
      return misplaced && flagged.length === 2 && flagged.includes('away.test.ts') && flagged.includes('url-away.test.ts');
    }),
  'MOD-L1': withGate(() => {
      const findings = moduleImportFindingsOf(modelImportFindingsOf, (imported) =>
        `model import 了 ${imported.spec}`, '纯逻辑只依赖 model / 类型');
      return verdictOf(findings, 'model 是纯的');
    }, () => moduleImportSelfTestOf('packages/m/src/model/a.ts', modelImportFindingsOf, "import { x } from 'react';\n", 'src/model/a.ts')),
  'MOD-L2': withGate(() => {
      const findings = moduleImportFindingsOf(componentImportFindingsOf, (imported) =>
        `component import 了 ${imported.spec}`, '组件只拿数据与回调');
      return verdictOf(findings, 'components 只面向浏览器');
    }, () => moduleImportSelfTestOf('packages/m/src/components/a.tsx', componentImportFindingsOf, "import { readFileSync } from 'node:fs';\n", 'src/components/a.tsx')),
  'MOD-C4': withGate(() =>
      verdictOf(moduleFindingsOf((file, rel, findings) => {
        for (const imported of importsOf(read(file))) {
          if (imported.spec !== '@/app' && !imported.spec.startsWith('@/app/') && !imported.spec.startsWith('@/modules/')) continue;
          findings.push(finding(rel, imported.line, `模块 import 了外壳路径 ${imported.spec}`, '只走 kit / mount deps'));
        }
      }), '模块不碰外壳源码'), () => tempImportTest('packages/m/src/model/a.ts', "import { x } from '@/app/x';\n", /^@\/app(?:\/|$)/)),
  'MOD-M2': withGate(() => {
      const findings = modulePackages().flatMap(({ dir, pkg }) => moduleManifestFindings(pkg, dir));
      return verdictOf(findings, '模块清单 / 面文件齐全');
    }, () => {
      const missing = moduleManifestFindings({ dsh: { workbench: { unit: 'x' }, workbenchFaces: {} } }, ROOT);
      const invalid = moduleManifestFindings(
        {
          dsh: {
            workbench: {
              apiVersion: 3,
              unit: 'x',
              title: { zh: '名字', en: '' },
              card: null,
              tools: [],
              host: { inject: [] },
            },
            workbenchFaces: { host: 'a', client: 'b' },
          },
        },
        ROOT,
      );
      return missing.length === 3 && invalid.some((one) => one.text.includes('title.en'));
    }),
  'MOD-L3': withGate(() => {
      const findings = [];
      for (const file of moduleSources()) {
        const rel = relative(ROOT, file).split('\\').join('/');
        const isHost = /\/src\/host\.ts(?:\.tpl)?$/.test(rel);
        const isClient = /\/src\/client\.tsx(?:\.tpl)?$/.test(rel);
        if (!isHost && !isClient) continue;
        for (const imported of importsOf(read(file))) {
          const bad = isHost
            ? /^react(?:\/|$)/.test(imported.spec) || imported.spec === '@dsh-workbench/core/client'
            : /^node:/.test(imported.spec) || isSharedHostSpec(imported.spec) || /(?:\.\/)?host$/.test(imported.spec);
          if (!bad) continue;
          findings.push(finding(rel, imported.line, `面跨运行时：${imported.spec}`, 'host 面只做宿主接线；client 面只做浏览器接线'));
        }
      }
      return verdictOf(findings, '两侧面各住各的');
    }, () => tempImportTest('packages/m/src/host.ts', "import { createElement } from 'react';\n", /^react(?:\/|$)/)),
};

