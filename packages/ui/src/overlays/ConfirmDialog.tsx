import * as AlertDialog from '@radix-ui/react-alert-dialog';
import { Button } from '../forms/Button';
import { useReturnFocus } from './useReturnFocus';
import './overlays.css';

export type ConfirmDialogProps = {
  open: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel: string;
  danger?: boolean;
};

export function ConfirmDialog({
  open,
  onConfirm,
  onCancel,
  title,
  description,
  confirmLabel,
  cancelLabel,
  danger,
}: ConfirmDialogProps) {
  const returnFocus = useReturnFocus(open);
  return (
    <AlertDialog.Root open={open} onOpenChange={(next) => (next ? undefined : onCancel())}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="mf-overlay" />
        <AlertDialog.Content className="mf-dialog" onCloseAutoFocus={returnFocus}>
          <AlertDialog.Title className="mf-dialog-title">{title}</AlertDialog.Title>
          <AlertDialog.Description className="mf-dialog-description">{description}</AlertDialog.Description>
          <div className="mf-dialog-actions">
            <AlertDialog.Cancel asChild>
              <Button>{cancelLabel}</Button>
            </AlertDialog.Cancel>
            <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm}>
              {confirmLabel}
            </Button>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
