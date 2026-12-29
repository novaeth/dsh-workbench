export const MODEL_FILE = /^src\/(model\/|messages\.ts$)/;

export const MODEL_BANNED = [
  /^react(?:\/|$)/,
  /^react-dom(?:\/|$)/,
  /^@deepseek-ai\//,
  /^@dsh-workbench\/core(?:\/client)?$/,
  /^@dsh-workbench\/shared\/host$/,
  /^node:/,
  /^opencli(?:\/|$)/,
  /^@\/components(?:\/|$)/,
  /^(?:\.\.?\/)+(?:components|host|client)(?:\/|$)/,
  /^(?:@\/|\.\.?\/)(?:host|client)$/,
];

export const COMPONENT_FILE = /^src\/components\//;

export const COMPONENT_BANNED = [
  /^@dsh-workbench\/shared\/host$/,
  /^@dsh-workbench\/core$/,
  /^node:/,
  /^opencli(?:\/|$)/,
  /^(?:\.\.?\/)+(?:host|client)$/,
  /^(?:@\/)(?:host|client)$/,
];

export const TEST_FILE = /\.(?:test|spec)\.[cm]?[jt]sx?(?:\.tpl)?$/;
export const TESTS_HOME = /(?:^|\/)__tests__\//;

const PROTOCOL =
  /\b(?:interface|type)\s+(UnitModuleFace|UnitMountResult|UnitClientFace|UnitClientApi|UnitModuleRegistry|UnitClientRegistry|UnitRegistry|HostContext|ClientContext|BoardProps)\b/g;

function lineOfIndex(text, index) {
  return text.slice(0, index).split('\n').length;
}

export function protocolDeclarationsOf(text) {
  return [...text.matchAll(PROTOCOL)].map((match) => ({
    name: match[1],
    line: lineOfIndex(text, match.index),
  }));
}

export function isMisplacedTest(rel) {
  return TEST_FILE.test(rel) && !TESTS_HOME.test(rel);
}

export function misplacedTests(files) {
  return files.filter(isMisplacedTest);
}

function bannedImportsOf(rule, rel, filePattern, banned, imports) {
  if (!filePattern.test(rel)) return [];
  return imports
    .filter((one) => one.typeOnly !== true && banned.some((pattern) => pattern.test(one.spec)))
    .map((one) => ({
      rule,
      file: rel,
      line: one.line,
      ...(one.column === undefined ? {} : { column: one.column }),
      spec: one.spec,
    }));
}

export function modelImportFindingsOf(rel, imports) {
  return bannedImportsOf('S81', rel, MODEL_FILE, MODEL_BANNED, imports);
}

export function componentImportFindingsOf(rel, imports) {
  return bannedImportsOf('S82', rel, COMPONENT_FILE, COMPONENT_BANNED, imports);
}
