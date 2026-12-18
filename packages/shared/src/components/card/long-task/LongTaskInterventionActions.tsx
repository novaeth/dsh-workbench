import {
  Button,
  IconRightUpOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives';
import { h } from '../../../lib/react.js';

export interface LongTaskRowInterventionAction {
  readonly key: string;
  readonly label: string;
  readonly kind?: 'open-url' | 'copy' | undefined;
  readonly title?: string | undefined;
  readonly primary?: boolean | undefined;
  readonly busy?: boolean | undefined;
  readonly onPress: () => void;
}

export interface LongTaskInterventionActionsProps {
  readonly actions: readonly LongTaskRowInterventionAction[];
  readonly label: string;
  readonly className: string;
  readonly disabled?: boolean | undefined;
  readonly emphasize?: boolean | undefined;
  readonly inline?: boolean | undefined;
}

/**
 * 人工干预那一排动作：行与详情共用同一份渲染，只是外壳类名不同。
 * @returns 一排按钮；没有动作就什么都不画。
 */
export function LongTaskInterventionActions({
  actions,
  label,
  className,
  disabled = false,
  emphasize = true,
  inline = false,
}: LongTaskInterventionActionsProps) {
  if (actions.length === 0) return null;
  return (
    <div className={className} role="group" aria-label={label}>
      {actions.map((action) => (
        <Button
          key={action.key}
          type="button"
          size="sm"
          variant={inline ? 'ghost' : emphasize && action.primary === true ? 'primary' : 'outline'}
          disabled={action.busy === true || disabled}
          onClick={action.onPress}
          {...(action.title === undefined ? {} : { title: action.title })}
        >
          {action.label}
          {action.kind === 'open-url' ? <IconRightUpOutlineRegular size={12} aria-hidden="true" /> : null}
        </Button>
      ))}
    </div>
  );
}
