import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { showModal } from '@openmrs/esm-framework';
import Pay1BillCard, { pay1View } from './pay1-bill-card.component';
import Pay1LabPaymentStatus from './pay1-lab-status.component';
import Pay1PaymentStatus from '../prescriptions/pay1-payment-status.component';
import { slipHtml } from './pay1-slip';
import {
  checkPay1Payment,
  plainSendProblem,
  sendBillToPay1,
  usePay1OrderStatus,
  usePay1Status,
  type Pay1BillStatus,
} from '../medication-request/pay1-status.resource';

// the shared react-i18next mock does not fill in {{values}}; these screens show them, so fill them in here
vi.mock('react-i18next', () => {
  const t = (key: string, fallback?: unknown, values?: Record<string, unknown>) =>
    typeof fallback === 'string' ? fallback.replace(/{{\s*(\w+)\s*}}/g, (_, k) => String(values?.[k] ?? '')) : key;
  return { useTranslation: () => ({ t, i18n: {} }) };
});

vi.mock('../medication-request/pay1-status.resource', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../medication-request/pay1-status.resource')>();
  return {
    ...actual,
    sendBillToPay1: vi.fn(),
    checkPay1Payment: vi.fn(),
    usePay1OrderStatus: vi.fn(),
    usePay1Status: vi.fn(),
  };
});

// the lab's "Create Pay1 bill" preview (20 Dec 2026): nothing unbilled in these tests
vi.mock('../medication-request/lab-bill.resource', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../medication-request/lab-bill.resource')>();
  return { ...actual, useLabBill: vi.fn(() => ({ preview: null, isLoading: false, mutate: vi.fn() })) };
});

const mockMutateAll = vi.fn();
vi.mock('swr', async (importOriginal) => {
  const actual = await importOriginal<typeof import('swr')>();
  return { ...actual, useSWRConfig: () => ({ mutate: mockMutateAll }) };
});

const mockSend = vi.mocked(sendBillToPay1);
const mockCheck = vi.mocked(checkPay1Payment);
const mockOrderStatus = vi.mocked(usePay1OrderStatus);
const mockShowModal = vi.mocked(showModal);
const mockUsePay1Status = vi.mocked(usePay1Status);

const t = ((key: string, fallback: string, values?: Record<string, unknown>) =>
  String(fallback).replace(/{{\s*(\w+)\s*}}/g, (_, k) => String(values?.[k] ?? ''))) as never;

const bill = (overrides: Partial<Pay1BillStatus> = {}): Pay1BillStatus => ({
  bill: 'bill-uuid',
  receiptNumber: '0042-7',
  billStatus: 'PENDING',
  total: 2400,
  patientName: 'Ada Obi',
  patientId: '1000ABC',
  patientPhone: '08031234567',
  phoneIsNextOfKin: false,
  phc: 'Alafara PHC',
  visitPaymentMethod: 'Pay1',
  pay1Visit: true,
  invoice: 'inv-uuid',
  pay1Status: 'PENDING',
  pay1InvoiceId: 'MH-0042-7',
  pay1Reference: 'P1REF9',
  pay1Amount: 2400,
  dateSent: '2026-12-10T09:00:00.000+0100',
  expiresOn: '2026-12-17T09:00:00.000+0100',
  dateLastChecked: '2026-12-10T09:05:00.000+0100',
  attempts: 1,
  datePaid: null,
  paymentMethod: null,
  paymentReference: null,
  problem: null,
  problemKind: null,
  autoSend: true,
  canSend: false,
  canCheck: true,
  items: [{ name: 'Paracetamol 500mg', quantity: 10, total: 2400, order: 'o1' }],
  ...overrides,
});

describe('pay1View', () => {
  it('names every state of a Pay1 bill, and hides other bills', () => {
    expect(pay1View(bill())).toBe('waiting');
    expect(pay1View(bill({ pay1Status: 'EXPIRED' }))).toBe('expired');
    expect(pay1View(bill({ pay1Status: 'FAILED' }))).toBe('failed');
    expect(pay1View(bill({ pay1Status: null, invoice: null }))).toBe('notSent');
    expect(pay1View(bill({ pay1Status: 'COMPLETED', billStatus: 'PAID' }))).toBe('paid');
    expect(pay1View(bill({ pay1Status: 'COMPLETED', billStatus: 'PAID', problem: 'double payment' }))).toBe(
      'paidProblem',
    );
    expect(pay1View(bill({ billStatus: 'PAID' }))).toBe('paidCashier');
    expect(pay1View(bill({ pay1Status: 'REVERSED' }))).toBe('reversed');
    expect(pay1View(bill({ pay1Visit: false, visitPaymentMethod: 'Cash', pay1Status: null }))).toBe('hidden');
    expect(pay1View(bill({ billVoided: true }))).toBe('hidden');
  });

  it('hides a bill with nothing to pay (every line NGN 0), unless it was paid or reversed', () => {
    expect(pay1View(bill({ total: 0, pay1Status: 'FAILED', problem: 'Nothing to pay on Pay1' }))).toBe('hidden');
    expect(pay1View(bill({ total: 0, pay1Status: null, invoice: null }))).toBe('hidden');
    expect(pay1View(bill({ total: 0, pay1Status: 'COMPLETED', billStatus: 'PAID' }))).toBe('paid');
    expect(pay1View(bill({ total: 0, pay1Status: 'REVERSED' }))).toBe('reversed');
  });
});

describe('Pay1BillCard', () => {
  beforeEach(() => {
    mockSend.mockReset();
    mockCheck.mockReset();
  });

  it('shows what the terminal needs while waiting: bill number, amount, phone, slip and check', () => {
    render(<Pay1BillCard status={bill()} />);
    expect(screen.getByTestId('pay1-status')).toHaveTextContent('Waiting for Pay1 payment');
    expect(screen.getByTestId('pay1-bill-number')).toHaveTextContent('MH-0042-7');
    expect(screen.getByTestId('pay1-amount')).toHaveTextContent('₦2,400.00');
    expect(screen.getByText(/Alafara PHC Pay1 terminal/)).toBeInTheDocument();
    expect(screen.getByTestId('pay1-phone')).toHaveTextContent('08031234567');
    expect(screen.getByTestId('pay1-patient')).toHaveTextContent('Ada Obi · 1000ABC');
    expect(screen.getByRole('button', { name: /Print slip/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Check payment now/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Send/ })).not.toBeInTheDocument();
  });

  it('says an expired bill is expired (not "not sent") and that a new bill is needed (no cash)', () => {
    render(<Pay1BillCard status={bill({ pay1Status: 'EXPIRED', problemKind: 'EXPIRED' })} />);
    expect(screen.getByTestId('pay1-status')).toHaveTextContent('Pay1 bill expired');
    expect(screen.getByText(/a new bill is needed/)).toBeInTheDocument();
    expect(screen.queryByText(/cashier/)).not.toBeInTheDocument();
    expect(screen.queryByText(/not sent/i)).not.toBeInTheDocument();
  });

  it('shows a payment of the wrong amount as its own red state, with both amounts', () => {
    const s = bill({
      problemKind: 'AMOUNT_MISMATCH',
      problem: 'Pay1 says COMPLETED for NGN 2000 but the bill sent was NGN 2400: not marked paid, check it',
    });
    expect(pay1View(s)).toBe('mismatch');
    render(<Pay1BillCard status={s} />);
    expect(screen.getByTestId('pay1-card').className).toMatch(/problem/);
    expect(screen.getByTestId('pay1-status')).toHaveTextContent('Wrong amount paid on Pay1');
    expect(screen.getByText(/Do not hand over the drugs yet/)).toBeInTheDocument();
    expect(screen.getByTestId('pay1-problem')).toHaveTextContent(/^Paid on Pay1: ₦2,000\.00 · Bill: ₦2,400\.00$/);
    expect(screen.getByTestId('pay1-bill-number')).toHaveTextContent('MH-0042-7');
    expect(screen.queryByRole('button', { name: /Print slip/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Check payment now/ })).toBeInTheDocument();
  });

  it('lets the pharmacist send a failed bill again', async () => {
    const onChanged = vi.fn();
    mockSend.mockResolvedValue({ data: { status: 'PENDING', invoiceId: 'MH-0042-7' } } as never);
    render(
      <Pay1BillCard
        status={bill({
          pay1Status: 'FAILED',
          problemKind: 'NOT_SENT',
          problem: 'Not sent: Pay1 did not answer in time',
          canSend: true,
          canCheck: false,
        })}
        onChanged={onChanged}
      />,
    );
    expect(screen.getByTestId('pay1-status')).toHaveTextContent('Not sent to Pay1');
    expect(screen.getByTestId('pay1-problem')).toHaveTextContent(
      /^MediHealth could not reach Pay1 just now \(internet or Pay1 is down\)\.$/,
    );
    await userEvent.click(screen.getByRole('button', { name: /Send again/ }));
    expect(mockSend).toHaveBeenCalledWith('bill-uuid');
    expect(onChanged).toHaveBeenCalled();
  });

  it('says plainly when Pay1 cannot be reached, and keeps what Pay1 itself said', () => {
    const t = (_key: string, fallback: string) => fallback;
    const down = 'MediHealth could not reach Pay1 just now (internet or Pay1 is down).';
    expect(plainSendProblem('The server could not connect to Pay1: Connection refused (Connection refused)', t)).toBe(
      down,
    );
    expect(plainSendProblem('Not sent: Could not reach Pay1: Network is unreachable', t)).toBe(down);
    expect(plainSendProblem('The server cannot find api.pay1one.com: check the Pay1 address', t)).toBe(down);
    expect(plainSendProblem('Secure (https) connection to Pay1 failed: handshake', t)).toBe(down);
    expect(plainSendProblem('Not sent: Pay1 rejected the details sent. Pay1 said: "bad phone"', t)).toBe(
      'Pay1 rejected the details sent. Pay1 said: "bad phone"',
    );
    expect(plainSendProblem(null, t)).toBe('');
  });

  it('says plainly when the PHC is not set up for Pay1 and who to ask (no cash)', () => {
    const problem =
      'Not sent: Jobele PHC has no Pay1 Biller ID yet (Pay1 gives one per facility), so its bills cannot go to Pay1. Set it in Administration > Pay1 (MediHealth) > Departments and terminals.';
    render(<Pay1BillCard status={bill({ pay1Status: 'FAILED', problem, problemKind: 'NOT_SENT', attempts: 1 })} />);
    expect(screen.getByTestId('pay1-status')).toHaveTextContent('Not sent to Pay1');
    const card = screen.getByTestId('pay1-card');
    expect(card).toHaveTextContent('Pay1 is not set up at this PHC yet');
    expect(card).toHaveTextContent('ask your Officer-in-Charge or the administrator');
    expect(card).not.toHaveTextContent('cashier');
    expect(card).not.toHaveTextContent('tries again by itself');
    expect(card).not.toHaveTextContent('Administration');
  });

  it('offers "Send to Pay1 now" for a bill that is not at Pay1 yet', () => {
    render(<Pay1BillCard status={bill({ pay1Status: null, invoice: null, canSend: true, canCheck: false })} />);
    expect(screen.getByTestId('pay1-status')).toHaveTextContent('Not at Pay1 yet');
    expect(screen.getByRole('button', { name: /Send to Pay1 now/ })).toBeInTheDocument();
  });

  it('asks Pay1 at once with "Check payment now"', async () => {
    const onChanged = vi.fn();
    mockCheck.mockResolvedValue({ data: { status: 'COMPLETED' } } as never);
    render(<Pay1BillCard status={bill()} onChanged={onChanged} />);
    await userEvent.click(screen.getByRole('button', { name: /Check payment now/ }));
    expect(mockCheck).toHaveBeenCalledWith('inv-uuid');
    expect(onChanged).toHaveBeenCalled();
  });

  it('warns when a bill paid at the cashier is still open on Pay1', () => {
    render(<Pay1BillCard status={bill({ billStatus: 'PAID' })} />);
    expect(screen.getByTestId('pay1-status')).toHaveTextContent('Paid at the cashier');
    expect(screen.getByTestId('pay1-problem')).toHaveTextContent('MH-0042-7 is still open');
  });

  it('lists the tests sharing a lab bill and marks the one the card was opened from', () => {
    render(
      <Pay1BillCard
        context="lab"
        order="order-2"
        status={bill({
          total: 1600,
          pay1Amount: 1600,
          items: [
            { name: 'Random Blood Sugar', quantity: 1, total: 1000, order: 'order-1' },
            { name: 'Malaria RDT', quantity: 1, total: 600, order: 'order-2' },
          ],
        })}
      />,
    );
    const items = screen.getAllByTestId('pay1-item');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('Random Blood Sugar');
    expect(items[0]).not.toHaveTextContent('(this test)');
    expect(items[1]).toHaveTextContent('Malaria RDT (this test)');
    expect(items[1]).toHaveTextContent('₦600.00');
    expect(screen.getByTestId('pay1-amount')).toHaveTextContent('₦1,600.00');
    expect(screen.queryByTestId('pay1-stopped-note')).not.toBeInTheDocument();
  });

  it('flags a test rejected after the bill reached Pay1 and points to a refund', () => {
    render(
      <Pay1BillCard
        context="lab"
        status={bill({
          total: 1600,
          pay1Amount: 1600,
          items: [
            { name: 'Random Blood Sugar', quantity: 1, total: 1000, order: 'order-1' },
            { name: 'Malaria RDT', quantity: 1, total: 600, order: 'order-2', stopped: 'REJECTED' },
          ],
        })}
      />,
    );
    expect(screen.getAllByTestId('pay1-item')[1]).toHaveTextContent('Rejected by the lab');
    expect(screen.getByTestId('pay1-stopped-note')).toHaveTextContent(
      'Malaria RDT will not be done, but a bill at Pay1 cannot be changed',
    );
    expect(screen.getByTestId('pay1-stopped-note')).toHaveTextContent('refund');
  });

  it('keeps a one-test lab bill and the pharmacy card free of the list', () => {
    const { unmount } = render(<Pay1BillCard context="lab" status={bill()} />);
    expect(screen.queryByTestId('pay1-items')).not.toBeInTheDocument();
    unmount();
    render(
      <Pay1BillCard
        status={bill({
          items: [
            { name: 'Paracetamol 500mg', quantity: 10, total: 1200, order: 'o1' },
            { name: 'Amoxicillin 500mg', quantity: 15, total: 1200, order: 'o2' },
          ],
        })}
      />,
    );
    expect(screen.queryByTestId('pay1-items')).not.toBeInTheDocument();
  });

  it('shows nothing for a bill of a visit paid another way', () => {
    const { container } = render(
      <Pay1BillCard status={bill({ pay1Visit: false, visitPaymentMethod: 'Cash', pay1Status: null })} />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});

describe('Pay1 slip', () => {
  it('carries the bill number, amount, phone and PHC, and escapes names', () => {
    const html = slipHtml(bill({ patientName: 'Ada <b>Obi</b>' }), t, new Date(Date.UTC(2026, 11, 10, 9, 0)));
    expect(html).toContain('MH-0042-7');
    expect(html).toContain('₦2,400.00');
    expect(html).toContain('08031234567');
    expect(html).toContain('Pay at the Alafara PHC Pay1 terminal');
    expect(html).toContain('Ada &lt;b&gt;Obi&lt;/b&gt;');
    expect(html).not.toContain('<b>Obi</b>');
  });
});

describe('Pay1LabPaymentStatus', () => {
  it('tags an unpaid test of a Pay1 visit and opens the bill card', async () => {
    mockOrderStatus.mockReturnValue({
      statuses: [bill({ total: 1000, pay1Amount: 1000 })],
      error: undefined,
      isLoading: false,
      mutate: vi.fn(),
    } as never);
    render(<Pay1LabPaymentStatus order={{ uuid: 'order-1' }} />);
    expect(screen.getByTestId('pay1-lab-tag')).toHaveTextContent('Pay1: not paid · ₦1,000.00');
    await userEvent.click(screen.getByTestId('pay1-lab-tag'));
    expect(mockShowModal).toHaveBeenCalledWith('pay1-bill-modal', expect.objectContaining({ bill: 'bill-uuid' }));
  });

  it('tags a test whose Pay1 payment was the wrong amount', () => {
    mockOrderStatus.mockReturnValue({
      statuses: [
        bill({
          total: 1000,
          pay1Amount: 1000,
          problemKind: 'AMOUNT_MISMATCH',
          problem: 'Pay1 says COMPLETED for NGN 1.00 but the bill sent was NGN 1000.00: not marked paid, check it',
        }),
      ],
      error: undefined,
      isLoading: false,
      mutate: vi.fn(),
    } as never);
    render(<Pay1LabPaymentStatus order={{ uuid: 'order-1' }} />);
    expect(screen.getByTestId('pay1-lab-tag')).toHaveTextContent('Pay1: wrong amount');
    expect(screen.getByTestId('pay1-lab-tag').className).toMatch(/tagProblem/);
  });

  it('says how many tests one bill covers, and tells the card which test was clicked', async () => {
    mockOrderStatus.mockReturnValue({
      statuses: [
        bill({
          total: 1600,
          pay1Amount: 1600,
          items: [
            { name: 'Random Blood Sugar', quantity: 1, total: 1000, order: 'order-1' },
            { name: 'Malaria RDT', quantity: 1, total: 600, order: 'order-2' },
          ],
        }),
      ],
      error: undefined,
      isLoading: false,
      mutate: vi.fn(),
    } as never);
    render(<Pay1LabPaymentStatus order={{ uuid: 'order-1' }} />);
    expect(screen.getByTestId('pay1-lab-tag')).toHaveTextContent('Pay1: not paid · ₦1,600.00 · 2 tests');
    await userEvent.click(screen.getByTestId('pay1-lab-tag'));
    expect(mockShowModal).toHaveBeenCalledWith(
      'pay1-bill-modal',
      expect.objectContaining({ bill: 'bill-uuid', order: 'order-1', context: 'lab' }),
    );
  });

  it('counts the tests on a bill not sent yet too', () => {
    mockOrderStatus.mockReturnValue({
      statuses: [
        bill({
          pay1Status: null,
          pay1InvoiceId: null,
          invoice: null,
          total: 3600,
          pay1Amount: null,
          items: [
            { name: 'Random Blood Sugar', quantity: 1, total: 1000, order: 'order-1' },
            { name: 'Malaria RDT', quantity: 1, total: 600, order: 'order-2' },
            { name: 'Widal', quantity: 1, total: 2000, order: 'order-3' },
          ],
        }),
      ],
      error: undefined,
      isLoading: false,
      mutate: vi.fn(),
    } as never);
    render(<Pay1LabPaymentStatus order={{ uuid: 'order-3' }} />);
    expect(screen.getByTestId('pay1-lab-tag')).toHaveTextContent('Pay1: not sent yet · ₦3,600.00 · 3 tests');
  });

  it('shows nothing for tests of visits paid another way', () => {
    mockOrderStatus.mockReturnValue({
      statuses: [bill({ pay1Visit: false, visitPaymentMethod: 'Cash', pay1Status: null })],
      error: undefined,
      isLoading: false,
      mutate: vi.fn(),
    } as never);
    const { container } = render(<Pay1LabPaymentStatus order={{ uuid: 'order-1' }} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('Pay1PaymentStatus (prescription)', () => {
  it('reloads the drug prices when the bill turns paid, so Dispense Drugs unlocks with the card', () => {
    mockMutateAll.mockReset();
    mockUsePay1Status.mockReturnValue({ status: bill(), error: undefined, isLoading: false, mutate: vi.fn() } as never);
    const { rerender } = render(<Pay1PaymentStatus receiptNumber="0042-7" />);
    expect(mockMutateAll).not.toHaveBeenCalled();
    mockUsePay1Status.mockReturnValue({
      status: bill({ billStatus: 'PAID', pay1Status: 'COMPLETED' }),
      error: undefined,
      isLoading: false,
      mutate: vi.fn(),
    } as never);
    rerender(<Pay1PaymentStatus receiptNumber="0042-7" />);
    expect(screen.getByTestId('pay1-status')).toHaveTextContent('Paid via Pay1');
    expect(mockMutateAll).toHaveBeenCalledTimes(1);
    const matches = mockMutateAll.mock.calls[0][0] as (key: unknown) => boolean;
    expect(matches('/openmrs/ws/rest/v1/billing/api/pharmacy-bill?encounter=e1')).toBe(true);
    expect(matches('/openmrs/ws/rest/v1/billing/api/pay1/status?bill=0042-7')).toBe(false);
  });
});
