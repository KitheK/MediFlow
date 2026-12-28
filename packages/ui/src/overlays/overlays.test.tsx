import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { useState } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from 'vitest-axe';
import * as axeMatchers from 'vitest-axe/matchers';
import { beforeAll, expect, test, vi } from 'vitest';
import { ConfirmDialog, Dialog, Toaster, notify } from './index';

expect.extend(axeMatchers);

const css = readFileSync(resolve(import.meta.dirname, 'overlays.css'), 'utf8');

beforeAll(() => {
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
    onchange: null,
  })) as typeof window.matchMedia;
});

function DialogDemo({ onClose }: { onClose?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Open it</button>
      <button>Other</button>
      <Dialog
        open={open}
        onClose={() => {
          onClose?.();
          setOpen(false);
        }}
        title="Edit visit"
        description="Change the visit time"
      >
        <input aria-label="First" />
        <input aria-label="Second" />
      </Dialog>
    </>
  );
}

test('a dialog has a name and a description and passes the accessibility check', async () => {
  const { container } = render(<DialogDemo />);
  await userEvent.click(screen.getByRole('button', { name: 'Open it' }));
  const dialog = screen.getByRole('dialog', { name: 'Edit visit' });
  expect(dialog).toHaveAccessibleDescription('Change the visit time');
  expect(await axe(document.body)).toHaveNoViolations();
  expect(container).toBeInTheDocument();
});

test('a dialog holds the keyboard focus inside while open', async () => {
  render(<DialogDemo />);
  await userEvent.click(screen.getByRole('button', { name: 'Open it' }));
  const dialog = screen.getByRole('dialog');
  for (let presses = 0; presses < 8; presses += 1) {
    await userEvent.tab();
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
  }
  for (let presses = 0; presses < 8; presses += 1) {
    await userEvent.tab({ shift: true });
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
  }
});

test('Escape closes a dialog and focus returns to the button that opened it', async () => {
  const onClose = vi.fn();
  render(<DialogDemo onClose={onClose} />);
  const opener = screen.getByRole('button', { name: 'Open it' });
  await userEvent.click(opener);
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  await userEvent.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(onClose).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(opener).toHaveFocus());
});

test('the close button closes a dialog and returns focus', async () => {
  render(<DialogDemo />);
  const opener = screen.getByRole('button', { name: 'Open it' });
  await userEvent.click(opener);
  await userEvent.click(screen.getByRole('button', { name: 'Close' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  await waitFor(() => expect(opener).toHaveFocus());
});

function ConfirmDemo({ onConfirm }: { onConfirm: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Delete</button>
      <ConfirmDialog
        open={open}
        onCancel={() => setOpen(false)}
        onConfirm={() => {
          onConfirm();
          setOpen(false);
        }}
        title="Delete this visit?"
        description="This cannot be undone."
        confirmLabel="Yes, delete"
        cancelLabel="Keep it"
        danger
      />
    </>
  );
}

test('a confirm dialog is an alert dialog that starts on the safe choice', async () => {
  render(<ConfirmDemo onConfirm={() => {}} />);
  await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
  expect(screen.getByRole('alertdialog', { name: 'Delete this visit?' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Keep it' })).toHaveFocus();
  expect(await axe(document.body)).toHaveNoViolations();
});

test('a confirm dialog closes with Escape without confirming and returns focus', async () => {
  const onConfirm = vi.fn();
  render(<ConfirmDemo onConfirm={onConfirm} />);
  const opener = screen.getByRole('button', { name: 'Delete' });
  await userEvent.click(opener);
  await userEvent.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  expect(onConfirm).not.toHaveBeenCalled();
  await waitFor(() => expect(opener).toHaveFocus());
});

test('a confirm dialog runs the confirmation only on the confirm button', async () => {
  const onConfirm = vi.fn();
  render(<ConfirmDemo onConfirm={onConfirm} />);
  await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
  await userEvent.click(screen.getByRole('button', { name: 'Yes, delete' }));
  expect(onConfirm).toHaveBeenCalledTimes(1);
});

test('a message is announced politely, an error firmly, and can be dismissed', async () => {
  render(<Toaster />);
  notify.success('Saved');
  const saved = await screen.findByText('Saved');
  expect(saved.closest('[role]')).toHaveAttribute('role', 'status');
  notify.error('Could not save');
  const failed = await screen.findByText('Could not save');
  expect(failed.closest('[role]')).toHaveAttribute('role', 'alert');
  notify.dismiss();
  await waitFor(() => expect(screen.queryByText('Saved')).not.toBeInTheDocument(), { timeout: 5000 });
});

test('the overlay styles use token colours, a visible focus outline and stay above the page', () => {
  expect(css).toMatch(/\.mf-dialog[^{]*\{[^}]*var\(--color-paper\)/);
  expect(css).toMatch(/:focus-visible[^{]*\{[^}]*outline:\s*3px solid var\(--color-teal-900\)/);
  expect(css).toMatch(/\.mf-overlay[^{]*\{[^}]*position:\s*fixed/);
  expect(css).not.toMatch(/#[0-9a-fA-F]{3,6}\b/);
});
