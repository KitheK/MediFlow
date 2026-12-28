import type { ReactNode } from 'react';
import * as RadixDialog from '@radix-ui/react-dialog';
import { Button } from '../forms/Button';
import { useReturnFocus } from './useReturnFocus';
import './overlays.css';

export type DialogProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  description: string;
  children?: ReactNode;
};

export function Dialog({ open, onClose, title, description, children }: DialogProps) {
  const returnFocus = useReturnFocus(open);
  return (
    <RadixDialog.Root open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="mf-overlay" />
        <RadixDialog.Content className="mf-dialog" onCloseAutoFocus={returnFocus}>
          <RadixDialog.Title className="mf-dialog-title">{title}</RadixDialog.Title>
          <RadixDialog.Description className="mf-dialog-description">{description}</RadixDialog.Description>
          <div className="mf-dialog-body">{children}</div>
          <div className="mf-dialog-actions">
            <RadixDialog.Close asChild>
              <Button>Close</Button>
            </RadixDialog.Close>
          </div>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
