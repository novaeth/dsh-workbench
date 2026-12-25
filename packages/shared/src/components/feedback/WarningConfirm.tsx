import type { ReactNode } from '../../lib/react.js';
import { h } from '../../lib/react.js';
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives';
import './WarningConfirm.css';

/**
 * `WarningConfirm` 的契约：警示弹窗的标题、说明、按钮文案与回调，不需要勾选确认。
 */
export interface WarningConfirmProps {
  /** 是否打开弹窗；`false` 时不渲染。 */
  readonly open: boolean;
  /** 标题（左侧带 dsh 警示图标）。 */
  readonly title: string;
  /** 标题下方的说明正文；不给不占位。 */
  readonly description?: ReactNode | undefined;
  /** 取消按钮文案。 */
  readonly cancelLabel: string;
  /** 确认按钮文案（主按钮，点下即触发 `onConfirm`）。 */
  readonly confirmLabel: string;
  /** 右上角关闭按钮的无障碍名；默认取 `cancelLabel`。 */
  readonly closeLabel?: string | undefined;
  /** 禁用确认按钮（取消与关闭始终可点）；默认 `false`。 */
  readonly disabled?: boolean | undefined;
  /** 点取消、右上角关闭、遮罩或 Esc 时触发。 */
  readonly onCancel: () => void;
  /** 点确认按钮时直接触发，无前置勾选。 */
  readonly onConfirm: () => void;
}

/**
 * 不需要勾选的警示确认弹窗：照 dsh `RiskConfirmation` 的外形（`Modal tone="warning"` + 取消/确认两颗按钮），去掉勾选框。
 * @returns 一个 `open` 时显示的警示确认弹窗。
 */
export function WarningConfirm({
  open,
  title,
  description,
  cancelLabel,
  confirmLabel,
  closeLabel,
  disabled = false,
  onCancel,
  onConfirm,
}: WarningConfirmProps) {
  const footer = [
    <Button key="cancel" type="button" variant="outline" onClick={onCancel}>
      {cancelLabel}
    </Button>,
    <Button key="confirm" type="button" variant="primary" disabled={disabled} onClick={onConfirm}>
      {confirmLabel}
    </Button>,
  ];
  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={title}
      tone="warning"
      className="wb-warningConfirmDialog"
      closeLabel={closeLabel ?? cancelLabel}
      footer={footer}
    >
      {description === undefined ? null : <p className="wb-warningConfirmDescription">{description}</p>}
    </Modal>
  );
}
