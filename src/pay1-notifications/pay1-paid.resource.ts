import useSWR from 'swr';
import { openmrsFetch, restBaseUrl } from '@openmrs/esm-framework';

/**
 * MediHealth: Pay1 payments for the pharmacy's notification bell, from the billing module
 * (GET billing/api/pay1/paid): bills paid on Pay1 at the login PHC in the last 24 hours, newest first.
 */
export interface Pay1PaidItem {
  name: string;
  quantity: number | null;
  total: number | null;
  order: string | null;
}

export interface Pay1Paid {
  invoiceId: string;
  bill: string;
  receiptNumber: string;
  billStatus: string;
  datePaid: string | number | null;
  amount: number | null;
  paymentMethod: string | null;
  problem: string | null;
  location: string | null;
  patientUuid: string | null;
  patientName: string | null;
  patientId: string | null;
  items: Array<Pay1PaidItem>;
  dispensed: boolean;
}

interface Pay1PaidResponse {
  location: string | null;
  payments: Array<Pay1Paid>;
}

export const pay1PaidUrl = `${restBaseUrl}/billing/api/pay1/paid`;

export function usePay1Paid(refreshInterval = 20000) {
  const { data, error, isLoading, mutate } = useSWR<{ data: Pay1PaidResponse }, Error>(pay1PaidUrl, openmrsFetch, {
    refreshInterval,
    // the bell is optional: never retry forever on a server without the Pay1 module
    shouldRetryOnError: false,
  });
  return { payments: data?.data?.payments ?? [], error, isLoading, mutate };
}

/** Name of the event a notification click sends, to open that patient's prescription in Dispensing. */
export const OPEN_PAY1_PAYMENT_EVENT = 'medihealth:pay1-open-payment';

export interface OpenPay1PaymentDetail {
  patientId: string | null;
  patientName: string | null;
  dispensed: boolean;
}

export function openPay1Payment(detail: OpenPay1PaymentDetail) {
  window.dispatchEvent(new CustomEvent<OpenPay1PaymentDetail>(OPEN_PAY1_PAYMENT_EVENT, { detail }));
}

const SEEN_LIMIT = 300;

function seenKey(userUuid: string | undefined) {
  return `medihealth.pay1.seenPayments.${userUuid ?? 'anonymous'}`;
}

/** Payments this user has already opened or marked read (per browser; a convenience only). */
export function loadSeen(userUuid: string | undefined): Array<string> {
  try {
    const value = JSON.parse(window.localStorage.getItem(seenKey(userUuid)) ?? '[]');
    return Array.isArray(value) ? value.filter((v) => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

export function saveSeen(userUuid: string | undefined, seen: Array<string>) {
  try {
    window.localStorage.setItem(seenKey(userUuid), JSON.stringify(seen.slice(-SEEN_LIMIT)));
  } catch {
    // private window or blocked storage: notifications simply show as new again
  }
}
