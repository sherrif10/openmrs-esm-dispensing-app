import useSWR from 'swr';
import { openmrsFetch, restBaseUrl } from '@openmrs/esm-framework';

/**
 * MediHealth: Pay1 payment status of a bill, from the billing module's Pay1 status API (needs only
 * "View Cashier Bills"). pay1Status is null when the bill was never sent to Pay1.
 */
export interface Pay1BillStatus {
  bill: string;
  receiptNumber: string;
  billStatus: string;
  total: number;
  patientName: string | null;
  patientId: string | null;
  patientPhone: string | null;
  phoneIsNextOfKin: boolean;
  visitPaymentMethod: string | null;
  pay1Status: 'PENDING' | 'COMPLETED' | 'REVERSED' | 'FAILED' | null;
  pay1InvoiceId: string | null;
  pay1Reference: string | null;
  datePaid: string | null;
  paymentMethod: string | null;
  paymentReference: string | null;
  problem: string | null;
}

export function usePay1Status(receiptNumber: string | null, refreshInterval = 15000) {
  const { data, error, isLoading } = useSWR<{ data: Array<Pay1BillStatus> }, Error>(
    receiptNumber ? `${restBaseUrl}/billing/api/pay1/status?bill=${encodeURIComponent(receiptNumber)}` : null,
    openmrsFetch,
    { refreshInterval },
  );
  return { status: data?.data?.[0] ?? null, error, isLoading };
}
