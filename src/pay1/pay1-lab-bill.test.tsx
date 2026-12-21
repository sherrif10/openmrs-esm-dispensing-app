import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { showModal, showSnackbar } from '@openmrs/esm-framework';
import Pay1LabPaymentStatus from './pay1-lab-status.component';
import { usePay1OrderStatus } from '../medication-request/pay1-status.resource';
import {
  anchorOrder,
  createLabBill,
  refreshLabRows,
  useLabBill,
  type LabBillPreview,
} from '../medication-request/lab-bill.resource';
import { playBillSound } from './bill-sound';

vi.mock('react-i18next', () => {
  const t = (key: string, fallback?: unknown, values?: Record<string, unknown>) =>
    typeof fallback === 'string' ? fallback.replace(/{{\s*(\w+)\s*}}/g, (_, k) => String(values?.[k] ?? '')) : key;
  return { useTranslation: () => ({ t, i18n: {} }) };
});

vi.mock('../medication-request/pay1-status.resource', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../medication-request/pay1-status.resource')>();
  return { ...actual, usePay1OrderStatus: vi.fn() };
});

vi.mock('../medication-request/lab-bill.resource', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../medication-request/lab-bill.resource')>();
  return { ...actual, useLabBill: vi.fn(), createLabBill: vi.fn(), refreshLabRows: vi.fn() };
});

const mockScopedMutate = vi.fn();
vi.mock('swr', async (importOriginal) => {
  const actual = await importOriginal<typeof import('swr')>();
  return { ...actual, useSWRConfig: () => ({ mutate: mockScopedMutate }) };
});

vi.mock('./bill-sound', () => ({ playBillSound: vi.fn(() => true), markOwnBill: vi.fn() }));

const mockOrderStatus = vi.mocked(usePay1OrderStatus);
const mockUseLabBill = vi.mocked(useLabBill);
const mockCreate = vi.mocked(createLabBill);
const mockRefresh = vi.mocked(refreshLabRows);
const mockSound = vi.mocked(playBillSound);
const mockShowModal = vi.mocked(showModal);
const mockSnackbar = vi.mocked(showSnackbar);

const preview = (overrides: Partial<LabBillPreview> = {}): LabBillPreview => ({
  visit: 'visit-1',
  pay1Visit: true,
  byLab: true,
  refusal: null,
  canCreate: true,
  tests: [
    {
      order: 'o1',
      orderNumber: 'ORD-1',
      test: 'Random Blood Sugar (RBS)',
      price: 1000,
      priced: true,
      exempted: false,
      billed: null,
      bill: null,
    },
    {
      order: 'o2',
      orderNumber: 'ORD-2',
      test: 'Malaria RDT',
      price: 600,
      priced: true,
      exempted: false,
      billed: null,
      bill: null,
    },
    {
      order: 'o3',
      orderNumber: 'ORD-3',
      test: 'Widal',
      price: 2000,
      priced: true,
      exempted: false,
      billed: null,
      bill: null,
    },
  ],
  unbilledCount: 3,
  unbilledTotal: 3600,
  ...overrides,
});

const show = (p: LabBillPreview | null) =>
  mockUseLabBill.mockReturnValue({ preview: p, error: undefined, isLoading: false, mutate: vi.fn() } as never);

describe('Lab: prices, total and Create Pay1 bill (the lab makes the bill)', () => {
  beforeEach(() => {
    mockOrderStatus.mockReturnValue({ statuses: [], error: undefined, isLoading: false, mutate: vi.fn() } as never);
    mockCreate.mockReset();
    mockSound.mockClear();
    mockShowModal.mockReset();
    mockShowModal.mockReturnValue(vi.fn() as never);
    mockRefresh.mockResolvedValue(undefined as never);
  });

  it('shows the price of each test not billed yet, without the total on the other rows', () => {
    show(preview());
    render(<Pay1LabPaymentStatus order={{ uuid: 'o1' }} />);
    expect(screen.getByTestId('lab-test-price')).toHaveTextContent('₦1,000.00 · not billed yet');
    expect(screen.queryByTestId('lab-create-bill')).not.toBeInTheDocument();
  });

  it('puts the total and the button under the last unbilled test', () => {
    show(preview());
    render(<Pay1LabPaymentStatus order={{ uuid: 'o3' }} />);
    expect(screen.getByTestId('lab-test-price')).toHaveTextContent('₦2,000.00 · not billed yet');
    expect(screen.getByTestId('lab-bill-total-text')).toHaveTextContent('Total for 3 test(s): ₦3,600.00');
    expect(screen.getByTestId('lab-create-bill')).toBeEnabled();
    expect(anchorOrder(preview())).toBe('o3');
  });

  it('creates one bill, rings, says so and opens the bill card with the slip', async () => {
    show(preview());
    mockCreate.mockResolvedValue({
      uuid: 'bill-9',
      receiptNumber: '0009-1',
      invoiceId: 'MH-0009-1',
      total: 3600,
      tests: 3,
      pay1: { status: 'PENDING', invoiceId: 'MH-0009-1', amount: 3600, problem: null },
    });
    render(<Pay1LabPaymentStatus order={{ uuid: 'o3' }} />);
    await userEvent.click(screen.getByTestId('lab-create-bill'));
    expect(mockCreate).toHaveBeenCalledWith('o3');
    expect(mockSound).toHaveBeenCalledTimes(1);
    expect(mockSnackbar).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'success', title: 'Pay1 bill MH-0009-1 created' }),
    );
    expect(mockRefresh).toHaveBeenCalledWith(mockScopedMutate);
    expect(mockShowModal).toHaveBeenCalledWith(
      'pay1-bill-modal',
      expect.objectContaining({ bill: 'bill-9', context: 'lab' }),
    );
  });

  it("shows the server's refusal when the bill cannot be made", async () => {
    show(preview());
    mockCreate.mockRejectedValue({
      responseBody: { error: 'Nothing to bill: every test of this visit with a price is already on a bill.' },
    });
    render(<Pay1LabPaymentStatus order={{ uuid: 'o3' }} />);
    await userEvent.click(screen.getByTestId('lab-create-bill'));
    expect(mockSnackbar).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'error', subtitle: expect.stringContaining('Nothing to bill') }),
    );
    expect(mockSound).not.toHaveBeenCalled();
  });

  it('greys the button out for users who may not create the bill', () => {
    show(preview({ canCreate: false }));
    render(<Pay1LabPaymentStatus order={{ uuid: 'o3' }} />);
    expect(screen.getByTestId('lab-create-bill')).toBeDisabled();
    expect(screen.getByText('Only the lab or a cashier can create this bill.')).toBeInTheDocument();
  });

  it('says why no bill can be made for a visit not started with Pay1, without a button', () => {
    show(
      preview({
        pay1Visit: false,
        canCreate: false,
        refusal:
          "No bill can be made: Alafara PHC takes payment through Pay1 only, and this patient's visit was not started with Pay1",
      }),
    );
    render(<Pay1LabPaymentStatus order={{ uuid: 'o3' }} />);
    expect(screen.getByTestId('lab-bill-refusal')).toHaveTextContent('not started with Pay1');
    expect(screen.queryByTestId('lab-create-bill')).not.toBeInTheDocument();
  });

  it('marks a test without a price as free and leaves it out of the total', () => {
    show(
      preview({
        tests: [
          {
            order: 'o1',
            orderNumber: 'ORD-1',
            test: 'RBS',
            price: 1000,
            priced: true,
            exempted: false,
            billed: null,
            bill: null,
          },
          {
            order: 'o4',
            orderNumber: 'ORD-4',
            test: 'Free test',
            price: null,
            priced: false,
            exempted: false,
            billed: null,
            bill: null,
          },
        ],
        unbilledCount: 1,
        unbilledTotal: 1000,
      }),
    );
    render(<Pay1LabPaymentStatus order={{ uuid: 'o4' }} />);
    expect(screen.getByTestId('lab-test-price')).toHaveTextContent('No price · no charge');
    expect(screen.queryByTestId('lab-create-bill')).not.toBeInTheDocument();
  });

  it('shows nothing for visits paid another way at other PHCs', () => {
    show(preview({ pay1Visit: false, canCreate: false, refusal: null }));
    const { container } = render(<Pay1LabPaymentStatus order={{ uuid: 'o3' }} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('refreshLabRows', () => {
  it("asks again for the lab prices and the Pay1 tags, through the app's own cache", async () => {
    const actual = await vi.importActual<typeof import('../medication-request/lab-bill.resource')>(
      '../medication-request/lab-bill.resource',
    );
    const mutate = vi.fn();
    actual.refreshLabRows(mutate as never);
    const matches = mutate.mock.calls[0][0] as (key: unknown) => boolean;
    expect(mutate.mock.calls[0]).toHaveLength(1); // revalidate only: the rows keep showing until the new answer
    expect(matches('/openmrs/ws/rest/v1/billing/api/lab-bill?order=o1')).toBe(true);
    expect(matches('/openmrs/ws/rest/v1/billing/api/pay1/status?order=o1')).toBe(true);
    expect(matches('/openmrs/ws/rest/v1/billing/api/pharmacy-bill?encounter=e1')).toBe(false);
  });
});
