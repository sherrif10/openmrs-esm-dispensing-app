import useSWR, { type useSWRConfig } from 'swr';
import { openmrsFetch, restBaseUrl } from '@openmrs/esm-framework';

/**
 * MediHealth Pay1 (20 Dec 2026): the lab makes the lab bill of a Pay1 visit itself. For any test of a
 * visit the billing module answers the visit's tests waiting for the lab with their prices, the total
 * not billed yet, and whether this user may press "Create Pay1 bill".
 */
export interface LabBillTest {
  order: string;
  orderNumber: string | null;
  test: string;
  price: number | null;
  priced: boolean;
  exempted: boolean;
  /** receipt number of the bill holding the test, null when not billed yet */
  billed: string | null;
  bill: string | null;
}

export interface LabBillPreview {
  visit: string | null;
  pay1Visit: boolean;
  /** the lab makes the bill (false: billed by itself as before) */
  byLab: boolean;
  /** why no bill can be made for this visit (Pay1-only PHC, visit not started with Pay1), or null */
  refusal: string | null;
  canCreate: boolean;
  tests: Array<LabBillTest>;
  unbilledCount: number;
  unbilledTotal: number;
}

export interface CreatedLabBill {
  uuid: string;
  receiptNumber: string;
  invoiceId: string;
  total: number;
  tests: number;
  pay1?: { status: string; invoiceId: string; amount: number; problem: string | null } | null;
}

const LAB_BILL = `${restBaseUrl}/billing/api/lab-bill`;

export const labBillUrl = (orderUuid: string) => `${LAB_BILL}?order=${encodeURIComponent(orderUuid)}`;

/** The visit's tests and prices for the test row of this order; refreshes every 20 s while something is unbilled. */
export function useLabBill(orderUuid: string | null | undefined) {
  const { data, error, isLoading, mutate } = useSWR<{ data: LabBillPreview }, Error>(
    orderUuid ? labBillUrl(orderUuid) : null,
    openmrsFetch,
    {
      refreshInterval: (latest) => (latest?.data && latest.data.unbilledCount > 0 ? 20000 : 0),
      shouldRetryOnError: false,
    },
  );
  return { preview: data?.data ?? null, error, isLoading, mutate };
}

/** "Create Pay1 bill": one bill for the visit's tests not billed yet, sent to Pay1 straight away. */
export async function createLabBill(orderUuid: string): Promise<CreatedLabBill> {
  const res = await openmrsFetch<CreatedLabBill>(LAB_BILL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: { order: orderUuid },
  });
  return res.data;
}

/**
 * After a bill was made: every test row on screen asks again (prices and Pay1 tags). Takes the mutate of
 * the app's own SWR cache (useSWRConfig), not the global one.
 */
export function refreshLabRows(mutate: ReturnType<typeof useSWRConfig>['mutate']) {
  return mutate(
    (key) =>
      typeof key === 'string' && (key.includes('/billing/api/lab-bill?') || key.includes('/billing/api/pay1/status?')),
  );
}

/** The test row that carries the total and the button: the last test of the visit not billed yet. */
export function anchorOrder(preview: LabBillPreview | null): string | null {
  if (!preview) {
    return null;
  }
  const open = preview.tests.filter((t) => !t.billed && t.priced);
  if (open.length) {
    return open[open.length - 1].order;
  }
  return preview.tests.length ? preview.tests[preview.tests.length - 1].order : null;
}
