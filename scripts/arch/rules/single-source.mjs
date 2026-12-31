import { structureLineRule } from './kit.mjs';

const HOST_RUNTIME = /^(?:src\/kernel\/host\/|src\/shared\/api\/host\/|src\/app\/host\.ts$)/;

const PLUGIN_SPECIFIER = /['"`]@deepseek-ai\/dsh-client-ui-primitives['"`]/;

const SEMVER_ANY = /['"`]\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?['"`]/;

const SEMVER_PRERELEASE = /['"`]\d+\.\d+\.\d+-[a-z]+\.\d+['"`]/;

const FALLBACK_VERSION = /\b(?:FALLBACK_DSH_UI|DSH_UI_VERSION)\s*[:=]\s*['"`]?\d/;

const isImport = (text) => /^(?:import|export)\b/.test(text) || /\bfrom\s+['"]/.test(text);

export function homeRootOnlyInShared({ id, hint, skip = () => false, env = false }) {
  return structureLineRule({
    id,
    title: '工作台家目录只有一处解析',
    hint,
    skip,
    hit: (text) => {
      if (/\bhomedir\b/.test(text)) return ['自己解析系统主目录（homedir）', hint];
      if (/['"`]\.dsh['"`]/.test(text)) return ['自己拼 `.dsh` 路径', hint];
      if (
        env &&
        (/\bprocess\.env\.(?:DSH_WORKBENCH_HOME|DSH_HOME)\b/.test(text) ||
          /['"`](?:DSH_WORKBENCH_HOME|DSH_HOME)['"`]/.test(text))
      ) {
        return ['自己读 DSH home 环境变量', hint];
      }
      return undefined;
    },
  });
}

export function dshSurfaceFromShared({
  id,
  hint,
  skip = () => false,
  hostImport = false,
  semver = 'any',
  fallback = false,
}) {
  return structureLineRule({
    id,
    title: 'dsh 原语包名与版本只有一处',
    hint,
    skip,
    hit: (text, record) => {
      if (hostImport && HOST_RUNTIME.test(record.rel) && /\bfrom\s+['"]@deepseek-ai\//.test(text)) {
        return ['宿主侧 import 了 dsh 的包', hint];
      }
      if (!isImport(text) && PLUGIN_SPECIFIER.test(text)) {
        return ['把 dsh 原语包名写成了字面量', hint];
      }
      if (semver === 'prerelease' ? SEMVER_PRERELEASE.test(text) : SEMVER_ANY.test(text)) {
        return ['代码里写死了版本号字面量', hint];
      }
      if (fallback && FALLBACK_VERSION.test(text)) {
        return ['写死了 dsh 回退版本号', hint];
      }
      return undefined;
    },
  });
}
