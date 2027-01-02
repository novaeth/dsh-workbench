import { deps, hygiene, library, metrics } from '@arch-guard/core/presets';
import { testsLiveInFolders } from './rules/tests-in-folders.mjs';

function softCapability(preferred, softSyntax, apiNames, hint) {
  return { preferred, softSyntax, apiNames, hint };
}

export const DEPENDENCY_ALLOWLIST = [
  'node:fs',
  '@deepseek-ai/cordis',
  '@deepseek-ai/cordis-plugin-group',
  '@deepseek-ai/cordis-plugin-include',
  '@deepseek-ai/cordis-plugin-loader',
  '@deepseek-ai/cordis-plugin-timer',
  '@dsh-workbench/adapters-default',
  '@dsh-workbench/shared',
  '@playwright/test',
  '@puppeteer/browsers',
  'commander',
  'dayjs',
  'execa',
  'fast-png',
  'fflate',
  'markdown-it',
  'modern-tar',
  'postcss',
  'prompts',
  'proper-lockfile',
  'semver',
  'tinyglobby',
  'which',
  'write-file-atomic',
  'yaml',
];

export const STACK_CAPABILITIES = {
  'e2e-driver': {
    preferred: '@playwright/test',
    syntax: ['puppeteer|chrome-remote-interface|webdriver'],
    hint: '浏览器 E2E 用 Playwright Test 驱动，不要手搓 CDP。',
  },
  'cli-args': 'commander',
  'directory-walk': {
    preferred: 'node:fs',
    softSyntax: ['for\\s*\\(\\s*const\\s+\\w+\\s+of\\s+readdirSync\\s*\\('],
    apiNames: ['walkFiles', 'walkDirectory'],
    hint: '目录遍历统一走 shared 的 walkFiles（node:fs 单一 owner）；别在调用点手写递归目录遍历',
  },
  'unique-id': 'crypto.randomUUID',
  'number-format': 'Intl.NumberFormat',
  'deep-equal': 'node:util.isDeepStrictEqual',
  datetime: 'dayjs',
  'deep-clone': 'structuredClone',
  'query-string': 'URLSearchParams',
  semver: {
    preferred: 'semver',
    syntax: [
      '\\^\\\\d\\+\\\\\\.\\\\d\\+\\\\\\.\\\\d\\+',
      "\\.split\\(\\s*['\"]\\.['\"]\\s*\\)\\.map\\(.*(?:parseInt|Number)",
    ],
    softSyntax: ["\\.split\\(\\s*['\"]\\.['\"]\\s*\\)"],
    apiNames: [
      'compareVersions',
      'compareSemver',
      'parseVersion',
      'isNewerVersion',
      'isStableVersion',
      'isPrereleaseVersion',
    ],
    hint: '用 semver：semver.valid / semver.gt / semver.satisfies / semver.prerelease —— 别手写版本号解析与比较',
  },
  'process-spawn': {
    preferred: 'execa',
    syntax: ['from\\s+[\'"]node:child_process[\'"]'],
    hint: '自己起进程用 execa；同步 / 跨平台差异交给它。',
  },
  'cli-locate': {
    preferred: 'which',
    syntax: ['\\bprocess\\.env\\.(?:PATH|PATHEXT)\\b'],
    hint: '自己扫 PATH / PATHEXT 用 which（它处理 PATHEXT 与大小写）。',
  },
  'file-lock': {
    preferred: 'proper-lockfile',
    syntax: ['\\bprocess\\.kill\\([^)]*,\\s*0\\)', 'flag:\\s*[\'"]wx[\'"]'],
    hint: '自己抢文件锁用 proper-lockfile（stale / 重试 / 跨平台）。',
  },
  'yaml-config': softCapability(
    'yaml',
    ["split\\(\\s*['\"]\\n['\"]\\s*\\)"],
    ['patternsFromYaml', 'parseWorkspaceYaml', 'readWorkspaceYaml', 'appendExclude'],
    '用 yaml：parse / parseDocument + LineCounter；别按行切 YAML',
  ),
  'pnpm-workspace-glob': softCapability(
    'tinyglobby',
    ['readdirSync\\(', 'isDirectory\\('],
    ['expandPattern', 'walkDirs', 'segmentMatches', 'dirsOfPattern'],
    '用 tinyglobby：globSync(patterns, { cwd, onlyDirectories })',
  ),
  'pnpm-lock-parse': softCapability(
    'yaml',
    ['pnpm-lock\\.yaml'],
    ['registryFromLockfile', 'lockEntries', 'readLockfile'],
    '用 yaml 读 packages 节点；别用字符窗口猜块',
  ),
  'css-rules': softCapability(
    'postcss',
    ['matchAll\\(/\\[\\^\\{\\}\\]'],
    ['selfManagedRowsIn', 'cssRulesIn', 'parseCssRules'],
    '用 postcss 走 AST；别用正则切 CSS 规则',
  ),
  'markdown-anchor': softCapability(
    'markdown-it',
    ['\\^\\{1,6\\}', 'matchAll\\(/\\]\\('],
    ['headingSlugsOf', 'slugOf', 'docLinksOf'],
    '用 markdown-it + github-slugger 生成标题锚点',
  ),
  'browser-download': {
    preferred: '@puppeteer/browsers',
    syntax: ['googlechromelabs\\.github\\.io/chrome-for-testing'],
    hint: '用 @puppeteer/browsers 的 install / resolveBuildId；别手抓 CFT 元数据再解压',
  },
  'atomic-state': {
    preferred: 'write-file-atomic',
    syntax: ['writeFileSync\\([^)]*\\.(?:sync\\.json|self-update\\.json)'],
    hint: '自己直写状态文件用 write-file-atomic（防写一半）。',
  },
  'archive-codec': {
    softSyntax: ['inflateRawSync\\(|createInflateRaw'],
    apiNames: ['readZipEntry', 'readTarEntry', 'tarEntriesOf', 'zipEntriesOf'],
    preferred: 'modern-tar',
    syntax: ['0x06054b50|0x02014b50|inflateRawSync|ustar'],
    hint: '解 release 归档用 modern-tar（*.tar.gz，配合 fflate 的 gunzipSync）与 fflate 的 unzipSync（*.zip）；别手写 ustar 头 / zip 中央目录解析',
  },
  'png-codec': {
    softSyntax: ['unfilter|Paeth|Adam7|zlibInflate'],
    apiNames: ['cropPng', 'crc32Of', 'paethOf', 'rowsOf', 'encodeOf'],
    preferred: 'fast-png',
    syntax: ['0xedb88320|paethOf|paethPredictor'],
    hint: '裁 PNG 用 fast-png 的 decode / encode；别手写 CRC 表、Paeth 预测与行滤波',
  },
};

export function stackDeps() {
  return deps({
    allow: DEPENDENCY_ALLOWLIST,
    fingerprints: [{ capability: 'query-string', allowOwn: false }],
    capabilities: STACK_CAPABILITIES,
  });
}

export function coverageMetrics(groups = []) {
  const zeroAllow = groups.flatMap(([files, reason]) =>
    (Array.isArray(files) ? files : [files]).map((file) => ({ file, reason })),
  );
  return metrics({
    coverage: {
      report: 'coverage/coverage-summary.json',
      mustCover: ['src/**'],
      ratchet: true,
      baselineFile: 'arch.coverage.json',
      zeroAllow,
    },
  });
}

export function stackArch(options = {}) {
  const {
    src = 'src',
    entry = ['index.ts'],
    modules = {},
    presets = [],
    roles = [],
    exceptions = [],
    extraRules = [],
    overrides = {},
    sourceForm = 'typescript',
  } = options;

  return {
    sourceForm,
    presets: [
      library({ src, entry, modules }),
      deps({
        capabilities: STACK_CAPABILITIES,
        fingerprints: [{ capability: 'query-string', allowOwn: false }],
      }),
      hygiene(),
      ...presets,
    ],
    overrides: {
      include: [`${src}/**`],
      addRoles: [
        { id: 'lib:tests-dir', pattern: `${src}/**/__tests__/**`, layer: 99, exclusive: true },
        ...roles,
      ],
      exceptions: [...exceptions],
      customRules: [testsLiveInFolders, ...extraRules],
      disable: ['H14'],
      ...overrides,
    },
  };
}
