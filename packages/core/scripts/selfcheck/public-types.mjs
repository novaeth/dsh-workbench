const rows = `
packages/shared/src/host/unit/face/unit-face.ts|UnitMountDeps=all
packages/shared/src/host/unit/face/host-kit.ts|HostKit=all
packages/shared/src/host/seam/unit-seam.ts|UnitSeam=run
packages/shared/src/host/seam/intent.ts|UnitSeamRequest=all
packages/shared/src/contract/unit/module-context.ts|HostContext=all
packages/shared/src/contract/protocol/platform.ts|HostSurface=all|ClientSurface=all
packages/shared/src/contract/readers/command.ts|CommandReader=run
packages/shared/src/contract/readers/git.ts|GitReader=all
packages/shared/src/contract/readers/lib.ts|LibReader=all
packages/shared/src/host/unit/value-handoff.ts|ValueHandoff=all
packages/shared/src/host/drafts/draft-store.ts|DraftStore=all
packages/shared/src/host/diy/diy-preset.ts|DiyPresetDeclaration=all
packages/shared/src/host/runtime/fs/workspace-store.ts|WorkspaceStore=for
packages/shared/src/host/unit/long-task-host.ts|LongTaskHost=define,treeSnapshots,runs
packages/shared/src/host/ai/port.ts|AiPort=ask,askJson,askRich,agent
packages/shared/src/contract/readers/data.ts|DataReader=read,request,requestMany,plan,submitPlan,submit|DataCallOptions=all
packages/shared/src/contract/unit/unit-capability.ts|NeedState=required
packages/shared/src/host/ai/types.ts|AiRequest=prompt,images,schema,signal,onStep,onDelta,model,temperature,retry,timeoutMs,strict
packages/shared/src/components/card/frame/board-module.ts|BoardModuleProps=all|CardView=loadingRows|CardViewCustomProps=all|ApprovalPlanData=all|ApprovalPlanExtra=all
packages/shared/src/components/card/frame/Activity.tsx|ActivityBlockProps=all|ActivityLineProps=all|ActivityActionProps=all
packages/shared/src/components/card/approval/ApprovalDetail.tsx|ApprovalDetailProps=all
packages/shared/src/components/card/approval/ApprovalPlan.tsx|ApprovalPlanProps=all
packages/shared/src/components/card/frame/Card.tsx|CardProps=all
packages/shared/src/components/card/frame/CardAnchor.tsx|CardAnchorProps=all
packages/shared/src/components/card/frame/CardBoundary.tsx|CardBoundaryProps=all
packages/shared/src/components/card/frame/CardHead.tsx|CardHeadProps=all
packages/shared/src/components/card/long-task/LongTaskRow.tsx|LongTaskRowProps=all
packages/shared/src/components/form/field/ChoiceGroup.tsx|ChoiceGroupOption=all|ChoiceGroupCommon=all|ChoiceGroupSingleProps=all|ChoiceGroupMultiProps=all
packages/shared/src/components/form/layout/ConfirmBar.tsx|ConfirmBarProps=all
packages/shared/src/components/form/field/Field.tsx|FieldProps=all
packages/shared/src/components/form/layout/FormTypes.ts|FormProps=all
packages/shared/src/components/form/layout/FormActions.tsx|FormActionsProps=all
packages/shared/src/components/form/layout/FormRows.tsx|FormRowsProps=all|FormRowProps=all
packages/shared/src/components/form/layout/SaveBar.tsx|SaveBarProps=all
packages/shared/src/components/form/field/SelectField.tsx|SelectFieldProps=all|SelectFieldOption=all|SelectFieldFooter=all|SelectFieldDataProps=all|SelectFieldSearchProps=all|SelectFieldOpenProps=all|SelectFieldLoadingProps=all|SelectFieldMenuProps=all|SelectFieldLookProps=all|SelectFieldFrameProps=all|SelectFieldConfig=all
packages/shared/src/components/form/field/TextField.tsx|TextFieldProps=all
packages/shared/src/components/feedback/EmptyIllustration.tsx|EmptyIllustrationProps=all
packages/shared/src/components/feedback/Note.tsx|NoteProps=all
packages/shared/src/components/feedback/ResourceStates.tsx|SkeletonRowsProps=all|CenteredStateProps=all|EmptyStateProps=all
packages/shared/src/components/feedback/Spinner.tsx|SpinnerProps=all
packages/shared/src/components/feedback/StateBlock.tsx|StateBlockProps=all
packages/shared/src/components/feedback/WarningConfirm.tsx|WarningConfirmProps=all
packages/shared/src/components/layout/Link.tsx|LinkProps=all
packages/shared/src/components/layout/Rows.tsx|RowsProps=all|RowProps=all
packages/shared/src/components/layout/SettingsSection.tsx|SettingsSectionProps=all
packages/shared/src/components/layout/Stack.tsx|StackProps=all
packages/shared/src/components/layout/icons.tsx|IconProps=all
packages/core/src/shared/components/blocker/BlockerState.tsx|BlockerStateProps=all
packages/core/src/shared/components/blocker/UnitBlocker.tsx|UnitBlockerProps=all
packages/core/src/shared/components/long-task/LongTaskSection.tsx|LongTaskSectionProps=all
packages/core/src/shared/hooks/data/resource-view.ts|ResourceState=all
packages/core/src/shared/hooks/runtime/use-platform.ts|PlatformView=all
packages/core/src/shared/hooks/data/use-visible-busy.ts|BusyView=all
packages/core/src/shared/hooks/unit/use-card-summary.ts|CardSummary=all
packages/core/src/shared/hooks/runtime/use-capability-gate.ts|CapabilityGate=all|CapabilityMapView=all
packages/core/src/shared/hooks/runtime/use-host-write.ts|HostWrite=all|HostWriteOptions=all
packages/core/src/shared/hooks/unit/use-unit-board.ts|CardFeed=all|UnitBoardOptions=all|UnitBoard=all
packages/core/src/shared/hooks/unit/unit-setup-machine.ts|UseUnitSetupOptions=all
packages/shared/src/components/layout/SetupShell.tsx|SetupShellProps=all|SetupStep=all|SetupStepContext=all|SetupSnapshot=all|UnitSetup=all|SetupShellLabels=all
packages/core/src/shared/hooks/data/use-api-resource.ts|ApiResourceOptions=all
packages/shared/src/api/workbench-client.ts|ApiError=all|ApiGetOptions=all
packages/shared/src/components/feedback/ProgressBar.tsx|ProgressBarProps=all
packages/shared/src/contract/long-task/tree.ts|LongTaskSegment=all
packages/shared/src/components/card/frame/use-text-marquee.ts|TextMarquee=all
`.trim().split("\n");

export const PUBLIC_TYPES = Object.fromEntries(
  rows.map((row) => {
    const [file, ...specs] = row.split('|');
    return [
      file,
      Object.fromEntries(
        specs.map((spec) => {
          const [name, members] = spec.split('=');
          return [name, members === 'all' ? 'all' : members.split(',')];
        }),
      ),
    ];
  }),
);

export function memberJsDocOf(rel) {
  return Object.keys(PUBLIC_TYPES[rel] ?? {});
}

export function documentedInterfaces() {
  return Object.entries(PUBLIC_TYPES).flatMap(([file, interfaces]) =>
    Object.entries(interfaces).map(([name, members]) => ({ file, name, members })),
  );
}