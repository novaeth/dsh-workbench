import '@/shared/styles/index.css';
import type { DshClientContext } from '@dsh-workbench/shared';
import { assembleClientSlots } from '@/app/units/slots';
import { createClientRuntime, disposeClientRuntime, installClientRuntime } from '@/app/layouts/client-runtime';
import { reportEntryFailure } from '@/shared/hooks/runtime/entry-report';
import { reportBootOk } from '@/shared/hooks/runtime/boot-ok';
import * as chipsModule from '@/shared/api/context-chips';
import * as apiResourceModule from '@/shared/hooks/data/use-api-resource';
import * as cardSummaryModule from '@/shared/hooks/unit/use-card-summary';
import * as factsModule from '@/shared/hooks/data/use-facts';
import { useHostWrite } from '@/shared/hooks/runtime/use-host-write';
import * as capabilityGateModule from '@/shared/hooks/runtime/use-capability-gate';
import * as unitBoardModule from '@/shared/hooks/unit/use-unit-board';
import * as visibleBusyModule from '@/shared/hooks/data/use-visible-busy';
import { usePlatform } from '@/shared/hooks/runtime/use-platform';
import * as blockerStateModule from '@/shared/components/blocker/BlockerState';
import { UnitBlocker } from '@/shared/components/blocker/UnitBlocker';
import { useUnitSetup } from '@/shared/hooks/unit/use-unit-setup';
import {
  ActivityAction, ActivityBlock, ActivityLine, ApprovalDetail, ApprovalPlan, Card, CardAnchor, CardBoundary,
  CardHead, CenteredState, ChoiceGroup, ConfirmBar, EmptyState, Field, Form, FormActions, FormRow, FormRows,
  IconBrandMark, IconConversation, IconModuleMark, IconNpm, IconPanelScreen, Link, LongTaskRow,
} from '@dsh-workbench/shared';
import {
  longTaskIsLive,
  MIN_BUSY_MS, Note, Row, Rows, SaveBar, SelectField, SettingsSection, SetupShell, SkeletonRows, Spinner, Stack,
  StateBlock, TextField, WarningConfirm, apiGet, apiPost, blockerOf, blockerOfCapability, blockerOfError, cardIdOf, cx,
  defaultSelectFilter, duplicateKeysOf, errorReasonOf, excerpt, factOfRoute, filterSelectOptions,
  firstProblemOf, formFirstProblemOf, formValuesOf, holdBusy, parseJsonLoose,
  parseLocalTimestamp, pathBase, readText, relativeTime, relativeTimeAgo, relativeTimeBucket, relativeTimeCompact,
  revealFirstProblem, searchTextOf, selectCursorValue, selectEntries, shortenPath, stepSelectCursor,
  writeText,
} from '@dsh-workbench/shared';
export { SchemaCardView as schemaCard } from '@/shared/components/SchemaCardView';
import { LongTaskSection } from '@/shared/components/long-task/LongTaskSection';
import { Tip } from '@/shared/components/Tip';

const cardComponents = {
  ActivityAction, ActivityBlock, ActivityLine, ApprovalDetail, ApprovalPlan, Card, CardAnchor, CardBoundary,
  CardHead, CenteredState, ChoiceGroup, ConfirmBar, EmptyState, Field, Form, FormActions, FormRow, FormRows,
  IconBrandMark, IconConversation, IconModuleMark, IconNpm, IconPanelScreen, Link, LongTaskRow,
  Note, Row, Rows,
};

const stateComponents = {
  SaveBar, SelectField, SettingsSection, SetupShell, SkeletonRows, Spinner, Stack, StateBlock, TextField, WarningConfirm,
};

export const kit = {
  hooks: {
    ...apiResourceModule,
    ...cardSummaryModule,
    ...factsModule,
    useHostWrite,
    ...capabilityGateModule,
    ...unitBoardModule,
    ...visibleBusyModule,
    usePlatform,
    useUnitSetup,
  },
  components: { ...blockerStateModule, ...cardComponents, ...stateComponents, LongTaskSection, Tip, UnitBlocker },

  api: { apiGet, apiPost, factOfRoute, ...chipsModule },
  lib: {
    longTaskIsLive,
    MIN_BUSY_MS, blockerOf, blockerOfCapability, blockerOfError, cardIdOf, cx, defaultSelectFilter, duplicateKeysOf,
    errorReasonOf, excerpt, filterSelectOptions, firstProblemOf, formFirstProblemOf, formValuesOf, holdBusy,
    parseJsonLoose, parseLocalTimestamp, pathBase, readText, relativeTime, relativeTimeAgo, relativeTimeBucket,
    relativeTimeCompact, revealFirstProblem, searchTextOf, selectCursorValue, selectEntries, shortenPath,
    stepSelectCursor, writeText,

  },
};

export const inject = ['slots', 'locale', 'layout', 'uiWorkspace', 'workspaces', 'remote', 'remote:session', 'remote:agentPresets', 'inputTriggers', 'conversation', 'contextMenus', 'sessions'];

export function apply(ctx: DshClientContext): void {
  const runtime = createClientRuntime();
  installClientRuntime(runtime);
  try {
    assembleClientSlots(ctx);
  } catch (error) {
    disposeClientRuntime();
    reportEntryFailure('mount', error);
    return;
  }
  reportBootOk();
}

export type Kit = typeof kit;
export type { ResourceState } from '@/shared/hooks/data/use-api-resource';
export type { CardSummary } from '@/shared/hooks/unit/use-card-summary';
export type { CardFeed, UnitBoard } from '@/shared/hooks/unit/use-unit-board';
