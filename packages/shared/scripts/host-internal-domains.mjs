const RAW_DOMAINS = `
[data]
contract/readers/command.js InstallFailure InstallFailureKind
contract/readers/data.js BrowserCaptureRow CallOverrides DataCallOptions DataError DataErrorCode DataFailure DataReader DataRequest DataResult PlanResults PlanStep PlanStepResult RecipeAuth RecipeCalls RecipeResults RequestPlan RequestRecipe SubmitPlanOptions
contract/readers/lib.js LibReader
contract/channel-protocol.js CHANNEL_API_VERSION CHANNEL_ARGV CHANNEL_CREDENTIAL_HEADERS CHANNEL_DEFAULT_MAX_BYTES CHANNEL_DEFAULT_TIMEOUT_MS CHANNEL_MAX_MAX_BYTES CHANNEL_MAX_TIMEOUT_MS CHANNEL_MIN_TIMEOUT_MS
contract/data-limits.js DATA_DEFAULT_TIMEOUT_MS
[dsh]
api/context-ref.js ContextRef encodeRef scanMarkers
api/dsh.js DshAgent DshAgentHandle DshAgentOptions DshAgentPresetDefinition DshAgentPresetDocument DshAgentPresetRegistry DshAgentPresetRow DshAgentPresetUnregister DshAgentRegistry DshApprovalService DshAssemblyContext DshAttachmentStore DshContentBlock DshDefaultModel DshHmr DshHostContext DshIndexRow DshLlm DshLlmStreamChunk DshObjectJsonSchema DshRequest DshResponse DshSandboxPolicy DshSessionController DshSessionId DshSessionReadFrame DshSessionStatus DshShell DshShellExecution DshSubagentRuntime DshSystemPrompt DshToolDefinition DshToolOutputDefinition DshToolRegistry DshToolRegistryView DshToolRunContext DshTypertGateway DshWebRoute DshWorkspaceRecord DshWorkspaceRegistry
[flow]
lib/plan-approval-shape.js APPROVAL_PLAN_FIELD_SHAPES APPROVAL_PLAN_LINES_MAX isApprovalPlanPlaceholder
lib/plan-approval.js PLAN_APPROVAL_FIELDS PlanApproval planApprovalMissingOf planApprovalOf
[git]
lib/git-failure.js gitFailureKindOf
[guards]
contract/blocker.js DIAG_AREAS DIAG_CLASSES DiagArea DiagClass diagMatches
contract/guards.js asRecord errorMessageOf isRecord looseRecordOf looseRecordOrUndefined messageOf nonEmptyStringsOf rawText recordOf stringsOf text textOrUndefined texts
i18n/index.js LOCALES
i18n/validate.js messagesProblemsOf
lib/loose-json.js looseJsonOf
lib/text.js parseJsonLoose
lib/version-order.js versionFloorVerdictOf
[longtask]
contract/long-task/row.js longTaskCurrentStage
contract/long-task/tree.js LongTaskSnapshot LongTaskStage LongTaskStageContext LongTaskStageWait LongTaskTreeChange LongTaskTreeDefinition LongTaskTreeRegistry answerRouteOf longTaskDeepestStage longTaskStageById recheckRouteOf runsRouteOf seenRouteOf stopRouteOf
contract/long-task/wait.js HumanWaitOptions HumanWaitPort HumanWaitProbeResult HumanWaitResult HumanWaitTimeoutError HumanWaitUnavailableError HumanWaitUnavailableReason waitForHuman
[plugin]
config/constants.js PLUGIN_ID
contract/plugin-source.js PluginPlanStep ProvisionProblem ResolvedPluginSource
contract/protocol/tool-names.js LONG_TASKS_STOP_TOOL TOOLBOX_CLOSE_TOOL TOOLBOX_LIST_TOOL TOOLBOX_OPEN_TOOL
contract/readme.js README_COPY_KEYS README_SECTION_HEADINGS README_SECTION_KEYS README_SHOTS_TITLE README_SOURCE_FILE README_SOURCE_KEYS ReadmeShot SHOT_KINDS readmeShotKindProblem readmeShotLines
[runtime]
config/constants.js ACTIONS_PREFIX API_PREFIX BROWSER_READ_SESSIONS BROWSER_SESSION_IDLE_MS DEFAULT_NPM_REGISTRY DIY_DEBUG_SERVICE DIY_RECORD_SERVICE EVENTS_PATH GIT_TIMEOUT_MS INSTALL_TIMEOUT_MS MARKET_JOURNAL_SERVICE MCP_TOOLS_SERVICE PANELS_SERVICE PANEL_STATE_PREFIX PANEL_STATE_SERVICE PREFLIGHT_DOCTOR_TIMEOUT_MS PREFLIGHT_FRESH_MS PREFLIGHT_INSTALL_TIMEOUT_MS PREFLIGHT_VERSION_TIMEOUT_MS PREFS_PREFIX PROBE_TTL_MS PROVISION_PREFIX SESSION_PROJECTIONS_SERVICE TOOLBOX_SERVICE WARM_TIMEOUT_MS
lib/bridge/bridge-issue-order.js bridgeIssuesInOrder
lib/concurrency.js mapWithLimit
lib/optional.js optionalOf
[supply]
lib/git-address.js gitAddressOf gitTransportCandidates
lib/git-install-spec.js gitInstallSpecOf gitInstallUrlOf marketInstallOf
lib/install-outcome.js installFailureTextOf installOutcomeOf installVerdictPhraseOf
lib/install-spec-source.js installSpecSourceOf localSpecPathOf marketPackageNameOf
lib/market-activity-outcome.js activityOutcomeOf isTerminalActivityStatus
lib/market-shared-target.js DEPENDENCY_KINDS DependencyKind parseDependencyId sharedNameOfTarget specPackageOfTarget targetBodyOfKind targetKindOf
lib/market-source-capabilities.js sourceCapabilitiesOf
lib/market-status.js marketStatus
lib/registry-address.js normalizeRegistry registryAddressOf sameRegistry
[text]
lib/text.js escapeRegExp
lib/localized.js localizedStrictOf
lib/log-line.js LOG_PREFIX HostLog HostLogSink HostLogSource hostLogOf logLineOf
lib/progress-category.js progressCategoryOf
[unit]
config/constants.js UNITS_SERVICE
contract/need-rollup.js sharedNeedBucketsOf
contract/needs.js BinNeed EnvNeed ExtensionNeed LibNeed NEED_KIND_SPECS NEED_STATUS_RANK Need SupplySource binScopeOf installableNeedsIn isInstallableKind isSupplyKind isSupplyNeed needBehindOf needIdOf worstNeedStatusOf
contract/unit.js PluginRelease UnitManifest UnitTitle effectiveNeedsOf needsOf supplyNeedsOf unitTitleKey
contract/unit/module-context.js ToolRunContext
contract/unit/unit-capability.js NeedProbeInput NeedState UnitCapability depOnlyOutdated
contract/unit/unit-declaration.js SUPPORTED_API_VERSIONS WORKBENCH_API_VERSION declarationApiVersionOf declarationProblemsOf readDeclaration
contract/unit/unit-id.js isUnitId
contract/workbench-contract.js ProvisionAction
[workspace]
lib/sidebar-contract.js SIDEBAR_CHILD_SLOTS SIDEBAR_FACTORY_CHILD_SLOTS diffSidebarContract parseSidebarContract
lib/site-host.js domainOfUrl hostOfUrl
lib/workspace/board-fact.js BoardFactState BoardProbe BoardSituation boardSituation
lib/workspace/workspace-folders.js folderContainingPath pathWithinFolder workspaceDirectoryRootOf workspaceFoldersOf
lib/workspace/workspace-name.js workspaceLabelOf
`;

const RAW_SOURCES = `
api/blocker-table.js
api/context-ref.js
api/dsh.js
config/constants.js
contract/blocker.js
contract/channel-protocol.js
contract/data-limits.js
contract/extension.js
contract/facts.js
contract/guards.js
contract/long-task/presentation.js
contract/long-task/row.js
contract/long-task/tree.js
contract/long-task/wait.js
contract/need-rollup.js
contract/needs.js
contract/plugin-source.js
contract/protocol/tool-names.js
contract/readers/cli.js
contract/readers/command.js
contract/readers/data.js
contract/readers/lib.js
contract/readme.js
contract/unit.js
contract/unit/module-context.js
contract/unit/unit-board.js
contract/unit/unit-capability.js
contract/unit/unit-declaration.js
contract/unit/unit-id.js
contract/workbench-contract.js
i18n/index.js
i18n/validate.js
lib/bridge/bridge-issue-order.js
lib/concurrency.js
lib/git-address.js
lib/git-failure.js
lib/git-install-spec.js
lib/install-outcome.js
lib/install-spec-source.js
lib/lifetime.js
lib/localized.js
lib/log-line.js
lib/loose-json.js
lib/market-activity-outcome.js
lib/market-shared-target.js
lib/market-source-capabilities.js
lib/market-status.js
lib/optional.js
lib/plan-approval-shape.js
lib/plan-approval.js
lib/progress-category.js
lib/registry-address.js
lib/sidebar-contract.js
lib/site-host.js
lib/text.js
lib/ui.js
lib/version-order.js
lib/workspace/board-fact.js
lib/workspace/workspace-folders.js
lib/workspace/workspace-name.js
`;

function parseDomains(text) {
  const out = {};
  let current;
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (trimmed === '') continue;
    if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
      current = trimmed.slice(1, -1);
      out[current] = {};
      continue;
    }
    const [spec, ...names] = trimmed.split(/\s+/);
    out[current][spec] = names;
  }
  return out;
}

export const HOST_INTERNAL_SOURCES = RAW_SOURCES.trim().split(/\s+/);

export const HOST_INTERNAL_DOMAINS = parseDomains(RAW_DOMAINS);
