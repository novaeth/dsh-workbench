import { createElement as h } from 'react';
import type { ReactNode, Translate } from '@dsh-workbench/shared';

import { SectionCheck } from '../../market/market/section-check';
import type { VersionsCheck, VersionsPart } from '../../market/market/use-module-versions';
import type { LatestCheckSummary } from '../market-rows/market-rows';
import type { CheckProgress } from './market-check-progress';

const NO_CHECK: VersionsCheck = { checking: false, failed: false, checkedAt: null };

export interface SectionChecksInput {
  readonly latestModules: LatestCheckSummary;
  readonly latestPlugins: LatestCheckSummary;
  readonly disabled: boolean;
  readonly moduleSourceFailed: boolean;
  readonly globalChecking: boolean;
  readonly moduleTotal: number;
  readonly pluginTotal: number;
  readonly progress?: CheckProgress | undefined;
  readonly onCheck?: ((part: VersionsPart) => void) | undefined;
}

export function sectionChecksOf(
  t: Translate,
  seats: { readonly modules?: VersionsCheck | undefined; readonly plugins?: VersionsCheck | undefined },
  input: SectionChecksInput,
): Readonly<Record<VersionsPart, ReactNode>> {
  const checkOf = (
    part: VersionsPart,
    seat: VersionsCheck,
    latest: LatestCheckSummary,
    sourceFailed: boolean,
    fallbackTotal: number,
  ): ReactNode => (
    <SectionCheck
      t={t}
      part={part}
      seat={seat}
      latest={latest}
      disabled={input.disabled}
      sourceFailed={sourceFailed}
      globalChecking={input.globalChecking}
      fallbackTotal={fallbackTotal}
      {...(input.progress?.[part] === undefined ? {} : { progress: input.progress[part] })}
      onCheck={input.onCheck}
    />
  );
  return {
    modules: checkOf('modules', seats.modules ?? NO_CHECK, input.latestModules, input.moduleSourceFailed, input.moduleTotal),
    plugins: checkOf('plugins', seats.plugins ?? NO_CHECK, input.latestPlugins, false, input.pluginTotal),
  };
}
