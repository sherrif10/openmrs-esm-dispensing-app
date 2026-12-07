import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useSession } from '@openmrs/esm-framework';
import Pay1PaidNotifications from './pay1-paid-notifications.component';
import { OPEN_PAY1_PAYMENT_EVENT, type Pay1Paid, usePay1Paid } from './pay1-paid.resource';

vi.mock('./pay1-paid.resource', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./pay1-paid.resource')>();
  return { ...actual, usePay1Paid: vi.fn() };
});

const mockUsePay1Paid = vi.mocked(usePay1Paid);
const mockUseSession = vi.mocked(useSession);

const payment = (id: string, name: string, dispensed = false): Pay1Paid => ({
  invoiceId: id,
  bill: 'b-' + id,
  receiptNumber: id.replace('MH-', ''),
  billStatus: 'PAID',
  datePaid: Date.UTC(2026, 11, 7, 9, 30),
  amount: 2400,
  paymentMethod: 'CARD',
  problem: null,
  location: 'Odo Ona Elewe PHC',
  patientUuid: 'p-' + id,
  patientName: name,
  patientId: '1000MUK',
  items: [{ name: 'Vitamin C Co 500mg', quantity: 48, total: 2400, order: 'o1' }],
  dispensed,
});

describe('Pay1PaidNotifications', () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockUseSession.mockReturnValue({ user: { uuid: 'user-1' } } as ReturnType<typeof useSession>);
  });

  it('shows nothing when the Pay1 API is not available', () => {
    mockUsePay1Paid.mockReturnValue({ payments: [], error: new Error('404'), isLoading: false, mutate: vi.fn() });
    const { container } = render(<Pay1PaidNotifications />);
    expect(container).toBeEmptyDOMElement();
  });

  it('counts new payments and lists patient, drug and amount', async () => {
    mockUsePay1Paid.mockReturnValue({
      payments: [payment('MH-0329-3', 'testingjethr jethro'), payment('MH-0330-1', 'Ada Obi', true)],
      error: undefined,
      isLoading: false,
      mutate: vi.fn(),
    });
    render(<Pay1PaidNotifications />);
    expect(screen.getByTestId('pay1-bell-count')).toHaveTextContent('2');

    await userEvent.click(screen.getByTestId('pay1-bell'));
    const items = screen.getAllByTestId('pay1-notification');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('testingjethr jethro (1000MUK)');
    expect(items[0]).toHaveTextContent('Vitamin C Co 500mg × 48');
    expect(items[0]).toHaveTextContent('₦2,400.00');
    expect(items[0]).toHaveTextContent('Ready to dispense');
    expect(items[1]).toHaveTextContent('Dispensed');
  });

  it('opens the patient and marks the payment read when clicked', async () => {
    mockUsePay1Paid.mockReturnValue({
      payments: [payment('MH-0329-3', 'testingjethr jethro')],
      error: undefined,
      isLoading: false,
      mutate: vi.fn(),
    });
    const opened = vi.fn();
    window.addEventListener(OPEN_PAY1_PAYMENT_EVENT, (e) => opened((e as CustomEvent).detail));
    render(<Pay1PaidNotifications />);

    await userEvent.click(screen.getByTestId('pay1-bell'));
    await userEvent.click(screen.getByTestId('pay1-notification'));

    expect(opened).toHaveBeenCalledWith({ patientId: '1000MUK', patientName: 'testingjethr jethro', dispensed: false });
    expect(screen.queryByTestId('pay1-bell-count')).not.toBeInTheDocument();
    expect(JSON.parse(window.localStorage.getItem('medihealth.pay1.seenPayments.user-1'))).toEqual(['MH-0329-3']);
  });
});
