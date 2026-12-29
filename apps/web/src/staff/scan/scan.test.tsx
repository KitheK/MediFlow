import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import api from '../../app/http';
import ScanPage from './index';

vi.mock('../../app/http', () => ({ default: { post: vi.fn() } }));

const post = vi.mocked(api.post);

const scan = {
  scan_id: '019b5a00-0000-7000-8000-000000000701',
  appointment_id: '019b5a00-0000-7000-8000-000000000501',
  display_name: 'Amara Example',
  date_of_birth: '1990-04-12',
  expires_at: '2026-12-26T09:02:00Z',
};
const grant = {
  permission_id: '019b5a00-0000-7000-8000-000000000801',
  appointment_id: scan.appointment_id,
  how: 'scan',
  expires_at: '2026-12-26T09:16:00Z',
  permission: 'signed-permission-example',
};

const scanTheCode = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.type(screen.getByLabelText('Care Pass code'), 'MFP1.code{Enter}');
  await screen.findByText('Amara Example');
};

describe('scan page', () => {
  beforeEach(() => {
    post.mockReset();
    post.mockImplementation(async (url: string) => ({ data: url === '/api/scans' ? scan : grant }));
  });
  afterEach(() => vi.useRealTimers());

  it('shows only the name and date of birth before confirming', async () => {
    const user = userEvent.setup();
    render(<ScanPage />);
    await scanTheCode(user);
    expect(screen.getByText('1990-04-12')).toBeInTheDocument();
    expect(screen.queryByText('Allergies')).not.toBeInTheDocument();
    expect(screen.queryByText('Not shown')).not.toBeInTheDocument();
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith('/api/scans', { code: 'MFP1.code' });
  });

  it('opens the view after confirming and says which sections are not shown', async () => {
    const user = userEvent.setup();
    render(<ScanPage />);
    await scanTheCode(user);
    await user.click(screen.getByRole('button', { name: 'Yes, this is the patient' }));
    expect(await screen.findByText('Allergies')).toBeInTheDocument();
    expect(post).toHaveBeenLastCalledWith(`/api/scans/${scan.scan_id}/confirm`);
    const hidden = screen.getByRole('list', { name: 'Sections not shown' });
    expect(hidden).toHaveTextContent('Test results');
    expect(screen.getByRole('list', { name: 'Sections shown' })).not.toHaveTextContent('Test results');
  });

  it('shows one message for a refused scan', async () => {
    post.mockRejectedValueOnce(new Error('403'));
    const user = userEvent.setup();
    render(<ScanPage />);
    await user.type(screen.getByLabelText('Care Pass code'), 'bad{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('This could not be opened.');
    expect(screen.queryByText('Allergies')).not.toBeInTheDocument();
  });

  it('cancelling shows nothing and returns to the scan', async () => {
    const user = userEvent.setup();
    render(<ScanPage />);
    await scanTheCode(user);
    await user.click(screen.getByRole('button', { name: 'No, cancel' }));
    expect(screen.getByLabelText('Care Pass code')).toHaveValue('');
    expect(screen.queryByText('Amara Example')).not.toBeInTheDocument();
  });

  it('closes the view by itself after 15 minutes', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<ScanPage />);
    await scanTheCode(user);
    await user.click(screen.getByRole('button', { name: 'Yes, this is the patient' }));
    await screen.findByText('Allergies');
    act(() => {
      vi.advanceTimersByTime(15 * 60 * 1000 - 1000);
    });
    expect(screen.getByText('Allergies')).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.queryByText('Allergies')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Care Pass code')).toBeInTheDocument();
  });
});
