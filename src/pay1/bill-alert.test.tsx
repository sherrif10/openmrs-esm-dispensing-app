import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { openmrsFetch, showSnackbar, useSession } from '@openmrs/esm-framework';
import BillAlert from './bill-alert.component';
import { isOwnBill, playBillSound, setBillSoundMuted, setBillSoundVersion } from './bill-sound';

vi.mock('react-i18next', () => {
  const t = (key: string, fallback?: unknown, values?: Record<string, unknown>) =>
    typeof fallback === 'string' ? fallback.replace(/{{\s*(\w+)\s*}}/g, (_, k) => String(values?.[k] ?? '')) : key;
  return { useTranslation: () => ({ t, i18n: {} }) };
});

vi.mock('./bill-sound', () => ({
  installSoundUnlock: vi.fn(),
  isBillSoundMuted: vi.fn(() => false),
  setBillSoundMuted: vi.fn(),
  playBillSound: vi.fn(() => true),
  isOwnBill: vi.fn(() => false),
  setBillSoundVersion: vi.fn(),
}));

const mockFetch = vi.mocked(openmrsFetch);
const mockSession = vi.mocked(useSession);
const mockSound = vi.mocked(playBillSound);
const mockSnackbar = vi.mocked(showSnackbar);
const mockOwn = vi.mocked(isOwnBill);

const newBill = (uuid: string) => ({
  uuid,
  receiptNumber: '0042-7',
  invoiceId: 'MH-0042-7',
  patient: 'Ada Obi',
  total: 3600,
  kind: 'lab',
  createdBy: 'Lab Alafara',
  pay1Visit: true,
});

const flush = async (ms = 0) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};

describe('BillAlert (new bill chime)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    window.localStorage.clear();
    mockSession.mockReturnValue({ user: { uuid: 'u1' }, sessionLocation: { uuid: 'alafara' } } as never);
    mockFetch.mockReset();
    mockSound.mockClear();
    mockSnackbar.mockClear();
    mockOwn.mockReturnValue(false);
  });
  afterEach(() => vi.useRealTimers());

  it('shows the bell to staff who handle bills, and rings once with a note for a new bill', async () => {
    mockFetch
      .mockResolvedValueOnce({ data: { latest: 10 } } as never)
      .mockResolvedValueOnce({ data: { latest: 11, bills: [newBill('b11')] } } as never);
    render(<BillAlert />);
    await flush();
    expect(screen.getByTestId('bill-sound-toggle')).toBeInTheDocument();
    expect(mockSound).not.toHaveBeenCalled(); // bills made before the page opened do not ring
    await flush(10000);
    expect(mockFetch).toHaveBeenLastCalledWith('/ws/rest/v1/billing/api/bill-alerts?after=10');
    expect(mockSound).toHaveBeenCalledTimes(1);
    expect(mockSnackbar).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'New bill MH-0042-7', subtitle: 'Ada Obi · ₦3,600.00 · Lab tests' }),
    );
  });

  it('rings the sound the system admin uploaded (the feed says which)', async () => {
    const mockVersion = vi.mocked(setBillSoundVersion);
    mockVersion.mockClear();
    mockFetch
      .mockResolvedValueOnce({ data: { latest: 10, sound: 'abc123' } } as never)
      .mockResolvedValueOnce({ data: { latest: 11, bills: [newBill('b11')], sound: null } } as never);
    render(<BillAlert />);
    await flush();
    expect(mockVersion).toHaveBeenLastCalledWith('abc123');
    await flush(10000);
    expect(mockVersion).toHaveBeenLastCalledWith(null); // the admin went back to the built-in chime
    expect(mockSound).toHaveBeenCalledTimes(1);
  });

  it('does not ring again for a bill this tab made', async () => {
    mockOwn.mockReturnValue(true);
    mockFetch
      .mockResolvedValueOnce({ data: { latest: 10 } } as never)
      .mockResolvedValueOnce({ data: { latest: 11, bills: [newBill('own')] } } as never);
    render(<BillAlert />);
    await flush();
    await flush(10000);
    expect(mockSound).not.toHaveBeenCalled();
    expect(mockSnackbar).not.toHaveBeenCalled();
  });

  it('shows nothing to users who may not see bills', async () => {
    mockFetch.mockRejectedValue({ response: { status: 403 } });
    const { container } = render(<BillAlert />);
    await flush();
    await flush(10000);
    expect(container).toBeEmptyDOMElement();
    expect(mockFetch).toHaveBeenCalledTimes(1); // stops asking
  });

  it('turns the sound off and on with the bell', async () => {
    mockFetch.mockResolvedValue({ data: { latest: 10, bills: [] } } as never);
    render(<BillAlert />);
    await flush();
    vi.useRealTimers();
    const bell = screen.getByTestId('bill-sound-toggle');
    await userEvent.click(bell);
    expect(vi.mocked(setBillSoundMuted)).toHaveBeenLastCalledWith(true);
    expect(bell).toHaveAttribute('data-muted', 'true');
    await userEvent.click(bell);
    expect(vi.mocked(setBillSoundMuted)).toHaveBeenLastCalledWith(false);
    expect(mockSound).toHaveBeenCalledWith(true); // a chime to hear it is on
  });
});
