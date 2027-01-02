import { existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { ADAPTER_ALLOWED_IMPORTS, adapterPackageDirs } from '../../arch/adapter-packages.mjs';
import { adapterImportFindingsOf } from '../../arch/adapter-imports.mjs';
import {
  CLIENT_GRAPH_HOST_PATHS,
  HOST_GRAPH_CLIENT_PATHS,
} from '../../../packages/core/arch/runtime-boundaries.mjs';
import { vendorFieldsOf } from '../../../packages/shared/arch/rules/kernel.mjs';
import {
  ROOT,
  SHARED_SRC,
  WORKBENCH_SRC,
  hostExportSpecsOf,
  importsOf,
  kernelSideFindings,
  layerOfShared,
  layerOfWorkbench,
  read,
  reachableFrom,
  relOf,
  reverseLayerFindings,
  scanImports,
  walkCode,
} from '../lib.mjs';
import { CORE_CONTRACT, CORE_PKG, contractEntryFindings } from './module-gates.mjs';
import { fail, finding, graphProbeOf, inProbe, isSharedHostSpec, pass, tempImportTest, verdictOf, withGate } from './common.mjs';

const ADAPTER_PACKAGES = adapterPackageDirs().map((dir) => join(ROOT, dir));

function wbRel(file) {
  return `src/${relOf(file, WORKBENCH_SRC)}`;
}

export function workbenchFindings() {
  return reverseLayerFindings(walkCode(WORKBENCH_SRC), WORKBENCH_SRC, layerOfWorkbench);
}

export function adapterUsageFindings() {
  return adapterImportFindingsOf().map((one) =>
    finding(
      one.file.startsWith('packages/core/src/') ? `src/${one.file.slice('packages/core/src/'.length)}` : one.file,
      one.line,
      `非组合根 import ${one.spec}`,
      '只从 shared/contract 取端口；具体 adapter 只在 app/host.ts 选',
    ),
  );
}

export function adapterUsageSelfTest() {
  return inProbe(
    {
      'packages/core/src/a.ts': "import { a } from '@dsh-workbench/adapter-runtime';\nexport const x = a;\n",
      'packages/core/src/b.ts': "export const load = () => import('@dsh-workbench/adapters-default');\n",
      'packages/core/src/c.ts': "export const load = () => require('@dsh-workbench/adapter-probe');\n",
      'packages/core/src/d.ts': "import type { X } from '@dsh-workbench/adapter-supply';\nexport type Y = X;\n",
      'packages/core/src/e.ts': "// import { a } from '@dsh-workbench/adapter-runtime';\nexport const a = 1;\n",
      'packages/core/src/f.ts': "export const s = \"from '@dsh-workbench/adapter-runtime'\";\n",
      'packages/core/src/i.ts': "import x = require('@dsh-workbench/adapter-probe');\nexport const y = x;\n",
      'packages/core/src/app/host.ts': "import { createAdapterSet } from '@dsh-workbench/adapters-default';\nexport const x = createAdapterSet;\n",
      'packages/shared/src/g.ts': "import { a } from '@dsh-workbench/adapter-runtime';\nexport const x = a;\n",
      'packages/module-tools/src/h.mjs': "export { x } from '@dsh-workbench/adapter-supply';\n",
    },
    ({ tmp }) => {
      const found = adapterImportFindingsOf({ repoRoot: tmp });
      const files = found.map((one) => one.file);
      const byFile = new Map(found.map((one) => [one.file, one]));
      return (
        found.length === 7 &&
        files.includes('packages/core/src/a.ts') &&
        byFile.get('packages/core/src/a.ts')?.line === 1 &&
        byFile.get('packages/core/src/b.ts')?.kind === 'dynamic' &&
        byFile.get('packages/core/src/c.ts')?.kind === 'require' &&
        byFile.get('packages/core/src/d.ts')?.typeOnly === true &&
        byFile.get('packages/core/src/i.ts')?.kind === 'require' &&
        files.includes('packages/shared/src/g.ts') &&
        files.includes('packages/module-tools/src/h.mjs') &&
        !files.includes('packages/core/src/e.ts') &&
        !files.includes('packages/core/src/f.ts') &&
        !files.includes('packages/core/src/app/host.ts')
      );
    },
  );
}

export function adapterPackageFindings() {
  const findings = [];
  for (const dir of ADAPTER_PACKAGES) {
    if (existsSync(join(dir, 'src', 'contract'))) {
      findings.push(finding(relative(ROOT, join(dir, 'src', 'contract')), 1, 'adapter 包内仍有 contract 拷贝', '协议只住 shared/src/contract/protocol'));
    }
    for (const file of walkCode(join(dir, 'src'))) {
      const rel = relative(ROOT, file);
      for (const { spec } of importsOf(read(file))) {
        if (spec.startsWith('.') || spec.startsWith('node:')) continue;
        if (spec.startsWith('@dsh-workbench/shared') || spec.startsWith('@dsh-workbench/adapter-')) continue;
        if (ADAPTER_ALLOWED_IMPORTS.test(spec)) continue;
        findings.push(finding(rel, 1, `adapter 包越界 import ${spec}`, '适配器只取 shared 契约/纯函数与自己的依赖'));
      }
    }
  }
  return findings;
}

export function opencliFindings(files, base) {
  return scanImports(
    files,
    base,
    (spec, rel) =>
      !rel.startsWith('adapters/') &&
      !/^modules\/panels\/model\/diy(?:-browser|-record)?\//.test(rel) &&
      !/^(?:@\/|\.{1,2}\/).*adapters\/opencli\//.test(spec) &&
      /opencli/i.test(spec),
    (spec) => `opencli import：${spec}`,
    '读走 DataReader；侦察/DIY 放 G2',
  ).map((one) => ({ ...one, file: `src/${one.file}` }));
}

export function browserHostFindings(graph, base) {
  const findings = [];
  for (const file of graph) {
    const rel = `src/${relOf(file, base)}`;
    if (CLIENT_GRAPH_HOST_PATHS.some((path) => rel === path || rel.startsWith(path))) {
      findings.push(finding(rel, 1, '浏览器入口可达宿主文件', '把宿主代码移出 client 可达图'));
    }
  }
  return findings;
}

export function sharedHostFindings(graph, base) {
  const findings = [];
  for (const file of graph) {
    const rel = `src/${relOf(file, base)}`;
    for (const imported of importsOf(read(file))) {
      if (imported.typeOnly || !isSharedHostSpec(imported.spec)) continue;
      findings.push(finding(rel, imported.line, '浏览器图包含 shared/host', '浏览器侧改走 kit / 类型'));
    }
  }
  return findings;
}

const SHARED_IMPLEMENTATION_IMPORTS = new Set(['opencli', 'execa', 'proper-lockfile', 'write-file-atomic']);

const SEAM_PROCESS_HOST = 'packages/shared/src/host/seam/process.ts';
const FS_WRITE_ENTRY = 'packages/shared/src/host/runtime/fs/fs-write.ts';
const LOCK_ENTRY = 'packages/shared/src/host/runtime/dir-lock.ts';

export function sharedAdapterFindings({ hasAdaptersDir, deps, imports }) {
  const findings = [];
  if (hasAdaptersDir) {
    findings.push(finding('packages/shared/src/adapters/', 1, 'shared 仍有适配器实现', '把实现搬进对应 adapter 包'));
  }
  for (const dep of deps) {
    if (dep.startsWith('@dsh-workbench/')) {
      findings.push(finding('packages/shared/package.json', 1, `shared 依赖了 ${dep}`, 'shared 只放契约与纯工具'));
    }
  }
  for (const [file, spec] of imports) {
    if (/^@dsh-workbench\/(?:core|adapter-)/.test(spec)) {
      findings.push(finding(file, 1, `shared import 了 ${spec}`, 'shared 不 import 外壳或适配器实现'));
      continue;
    }
    if (file === SEAM_PROCESS_HOST && spec === 'execa') continue;
    if (file === FS_WRITE_ENTRY && spec === 'write-file-atomic') continue;
    if (file === LOCK_ENTRY && spec === 'proper-lockfile') continue;
    if (SHARED_IMPLEMENTATION_IMPORTS.has(spec)) {
      findings.push(finding(file, 1, `shared import 了 ${spec}`, '执行 / 锁 / 原子写属于适配器实现'));
    }
  }
  return findings;
}

export const workbenchGraphGates = {
  'WB-L1': withGate(() => {
      const findings = workbenchFindings().map((one) => ({
        ...one,
        file: `src/${one.file}`,
        fix: one.fix ?? '把依赖挪到下层；不要提高层号',
      }));
      return verdictOf(findings, '所有 import 都是向下依赖');
    }, () => {
      return layerOfWorkbench('src/app/layouts/x.ts') === 6 && layerOfWorkbench('src/dev/x.ts') === 9;
    }),
  'WB-L2': withGate(() => {
      const findings = kernelSideFindings(walkCode(join(WORKBENCH_SRC, 'kernel')), WORKBENCH_SRC).map((one) => ({
        ...one,
        file: `src/${one.file}`,
      }));
      return verdictOf(findings, '两侧各住各的');
    }, () => {
      return inProbe(
        {
          'src/kernel/host/a.ts': "import { b } from '../client/b';\nexport const a = b;\n",
          'src/kernel/client/b.ts': 'export const b = 1;\n',
        },
        ({ tmp, at }) => kernelSideFindings([at('src/kernel/host/a.ts')], tmp).length === 1,
      );
    }),
  'WB-L3': withGate(() => {
      const findings = workbenchFindings()
        .filter((one) => one.from === 6 && one.to === 9)
        .map((one) => finding(`src/${one.file}`, one.line, one.text, 'DevSurface 端口化，由 app 注入实现'));
      return verdictOf(findings, 'shell 没有 dev 依赖');
    }, () => {
      return inProbe(
        {
          'src/app/layouts/a.ts': "import { b } from '../../dev/b';\nexport const a = b;\n",
          'src/dev/b.ts': 'export const b = 1;\n',
        },
        ({ tmp, at }) =>
          reverseLayerFindings([at('src/app/layouts/a.ts')], join(tmp, 'src'), layerOfWorkbench).filter(
            (one) => one.from === 6 && one.to === 9,
          ).length === 1,
      );
    }),
  'WB-K1': withGate(() => {
      const banned = [
        /^react(?:\/|$)/,
        /^react-dom(?:\/|$)/,
        /^@deepseek-ai\//,
        /^@\/app\//,
        /^@\/modules\//,
        /^@\/dev\//,
        /^@\/adapters\//,
        /^@\/shared\/hooks\//,
        /^@\/shared\/components\//,
        /^@\/shared\/api\/host\//,
      ];
      const findings = scanImports(
        walkCode(join(WORKBENCH_SRC, 'kernel')),
        WORKBENCH_SRC,
        (spec) => banned.some((pattern) => pattern.test(spec)),
        (spec) => `kernel import 了 ${spec}`,
        '只留端口类型；实现放 adapters',
      ).map((one) => ({ ...one, file: `src/${one.file}` }));
      return verdictOf(findings, 'kernel 只依赖端口');
    }, () => {
      return inProbe(
        { 'src/kernel/host/a.ts': "import { createElement } from 'react';\nexport const a = createElement;\n" },
        ({ tmp, at }) =>
          scanImports([at('src/kernel/host/a.ts')], tmp, (spec) => /^react(?:\/|$)/.test(spec), () => 'x', 'fix').length === 1,
      );
    }),
  'WB-K2': withGate(() => {
      const fields = vendorFieldsOf(read(join(SHARED_SRC, 'host/unit/face/unit-face.ts')));
      if (fields.length === 0) return pass('没有新增供应商字段');
      return fail(fields.map((field) =>
        finding('src/host/unit/face/unit-face.ts', field.line, `UnitMountDeps 新增 ${field.name}`, '放进 adapter 端口，不进每个模块都收的 deps'),
      ));
    }, () => {
      return vendorFieldsOf('export interface UnitMountDeps {\n  readonly browserX: string;\n}\n').length === 1;
    }),
  'WB-C1': withGate(() => {
      const findings = contractEntryFindings(existsSync(CORE_CONTRACT), JSON.parse(read(CORE_PKG)), []);
      return verdictOf(findings, 'contract 入口存在');
    }, () => {
      return contractEntryFindings(false, { exports: {} }, []).length === 2;
    }),
  'WB-A1': withGate(() => {
    const findings = [...opencliFindings(walkCode(WORKBENCH_SRC), WORKBENCH_SRC), ...adapterPackageFindings(), ...adapterUsageFindings()];
    return verdictOf(findings, 'opencli、adapter 包与组合根都收口');
  }, () => {
    return tempImportTest('src/app/host.ts', "import { x } from 'opencli';\n", /opencli/i) && adapterUsageSelfTest();
  }),
  'WB-R1': withGate(() => {
      const graph = reachableFrom(join(WORKBENCH_SRC, 'app/client.tsx'), WORKBENCH_SRC, { valuesOnly: true });
      const findings = browserHostFindings(graph, WORKBENCH_SRC);
      return verdictOf(findings, `${graph.size} 个文件无宿主层`);
    }, () => graphProbeOf(
      { 'src/app/client.tsx': "import '../kernel/host/a';\n", 'src/kernel/host/a.ts': 'export const a = 1;\n' },
      (graph, root) => browserHostFindings(graph, root).length === 1,
    )),
  'WB-R2': withGate(() => {
      const graph = reachableFrom(join(WORKBENCH_SRC, 'app/host.ts'), WORKBENCH_SRC, { valuesOnly: true });
      const banned = HOST_GRAPH_CLIENT_PATHS;
      const findings = [];
      for (const file of graph) {
        const rel = wbRel(file);
        if (!banned.some((prefix) => rel.startsWith(prefix))) continue;
        findings.push(finding(rel, 1, '宿主入口可达浏览器侧文件', '宿主侧只走 /host 与 kernel'));
      }
      return verdictOf(findings, `${graph.size} 个文件无浏览器层`);
    }, () => {
      return inProbe(
        { 'src/app/host.ts': "import './layouts/a';\n", 'src/app/layouts/a.ts': 'export const a = 1;\n' },
        ({ tmp, at }) =>
          [...reachableFrom(at('src/app/host.ts'), join(tmp, 'src'), { valuesOnly: true })].some((file) =>
            relative(join(tmp, 'src'), file).split('\\').join('/').startsWith('app/layouts/'),
          ),
      );
    }),
  'WB-R3': withGate(() => {
      const findings = sharedHostFindings(reachableFrom(join(WORKBENCH_SRC, 'app/client.tsx'), WORKBENCH_SRC, { valuesOnly: true }), WORKBENCH_SRC);
      return verdictOf(findings, 'shared/host 不在浏览器图');
    }, () => graphProbeOf(
      { 'src/app/client.tsx': "import { x } from '@dsh-workbench/shared/host';\nexport const a = x;\n" },
      (graph, root) => sharedHostFindings(graph, root).length === 1,
    )),
  'WB-R4': withGate(() => {
      const client = reachableFrom(join(WORKBENCH_SRC, 'app/client.tsx'), WORKBENCH_SRC, { valuesOnly: true });
      const host = reachableFrom(join(WORKBENCH_SRC, 'app/host.ts'), WORKBENCH_SRC, { valuesOnly: true });
      const findings = [];
      const hostFile = join(WORKBENCH_SRC, 'app/units/host.ts');
      const manifestsFile = join(WORKBENCH_SRC, 'app/units/manifests.ts');
      if (client.has(hostFile)) findings.push(finding('src/app/units/host.ts', 1, '浏览器图包含 host 装配', '只从 app/host.ts 引'));
      if (host.has(manifestsFile)) findings.push(finding('src/app/units/manifests.ts', 1, '宿主图包含清单加载器', '只从 app/client.tsx 引'));
      return verdictOf(findings, 'app/units 两侧分开');
    }, () => {
      return inProbe(
        { 'src/app/client.tsx': "import './units/manifests';\n", 'src/app/units/manifests.ts': 'export const m = 1;\n' },
        ({ tmp, at }) =>
          reachableFrom(at('src/app/client.tsx'), join(tmp, 'src'), { valuesOnly: true }).has(at('src/app/units/manifests.ts')),
      );
    }),
  'SH-L1': withGate(() => {
      const findings = reverseLayerFindings(walkCode(SHARED_SRC), SHARED_SRC, layerOfShared).map((one) => ({
        ...one,
        file: `src/${one.file}`,
        fix: '按 contract 1 / lib 2 / ui 3 / adapters 4 / testing 99 落位',
      }));
      return verdictOf(findings, 'shared 所有 import 向下');
    }, () => {
      return inProbe(
        { 'src/components/a.ts': "import { x } from '../api/x';\nexport const a = x;\n", 'src/api/x.ts': 'export const x = 1;\n' },
        ({ tmp, at }) => reverseLayerFindings([at('src/components/a.ts')], join(tmp, 'src'), layerOfShared).length === 1,
      );
    }),
  'SH-R1': withGate(() => {
      const findings = hostExportSpecsOf(read(join(SHARED_SRC, 'index.ts'))).map((imported) =>
        finding('src/index.ts', imported.line, `浏览器入口导出 ${imported.spec}`, '根入口只留组件与纯函数；宿主侧走 /host'),
      );
      return verdictOf(findings, 'index.ts 不含 host');
    }, () => {
      return hostExportSpecsOf("export * from './host/x.js';\n").length === 1;
    }),
  'SH-A1': withGate(() => {
      const pkg = JSON.parse(read(join(ROOT, 'packages/shared/package.json')));
      const deps = [
        ...Object.keys(pkg.dependencies ?? {}),
        ...Object.keys(pkg.peerDependencies ?? {}),
        ...Object.keys(pkg.optionalDependencies ?? {}),
      ];
      const imports = walkCode(SHARED_SRC).flatMap((file) => {
        const rel = relative(ROOT, file).split('\\').join('/');
        return importsOf(read(file)).map((one) => [rel, one.spec]);
      });
      const findings = sharedAdapterFindings({
        hasAdaptersDir: existsSync(join(SHARED_SRC, 'adapters')),
        deps,
        imports,
      });
      return verdictOf(findings, 'shared 只依赖契约与纯工具');
    }, () => {
      const one = (input) => sharedAdapterFindings({ hasAdaptersDir: false, deps: [], imports: [], ...input }).length;
      return (
        one({ hasAdaptersDir: true }) === 1 &&
        one({ deps: ['@dsh-workbench/core'] }) === 1 &&
        one({ imports: [['src/a.ts', '@dsh-workbench/adapter-supply']] }) === 1 &&
        one({ imports: [['src/a.ts', 'execa']] }) === 1 &&
        one({ imports: [['packages/shared/src/host/seam/process.ts', 'execa']] }) === 0 &&
        one({ imports: [['packages/shared/src/host/runtime/fs/fs-write.ts', 'write-file-atomic']] }) === 0 &&
        one({}) === 0
      );
    }),
  'SH-K1': withGate(() => {
      const banned = [/^react(?:\/|$)/, /^react-dom(?:\/|$)/, /^@deepseek-ai\//, /^node:/, /opencli/i, /^\.\.\/host\//];
      const findings = scanImports(
        walkCode(join(SHARED_SRC, 'contract')),
        SHARED_SRC,
        (spec) => banned.some((pattern) => pattern.test(spec)),
        (spec) => `contract import 了 ${spec}`,
        'contract 只放类型与纯数据',
      ).map((one) => ({ ...one, file: `src/${one.file}` }));
      return verdictOf(findings, 'contract 是纯的');
    }, () => tempImportTest('src/contract/a.ts', "import { readFileSync } from 'node:fs';\n", /^node:/)),
};

