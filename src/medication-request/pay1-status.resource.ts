import useSWR from 'swr';
import { openmrsFetch, restBaseUrl } from '@openmrs/esm-framework';

/**
 * MediHealth: Pay1 payment status of a bill, from the billing module's Pay1 status API (needs "View
 * Cashier Bills"; the lab may also look up its tests' bills). pay1Status is null when the bill was never
 * sent to Pay1. Users see only bills of the PHC they logged in at.
 */
export type Pay1InvoiceStatus = 'PENDING' | 'COMPLETED' | 'REVERSED' | 'FAILED' | 'EXPIRED';

export type Pay1ProblemKind =
  | 'NOT_SENT'
  | 'AMOUNT_MISMATCH'
  | 'CHECK_FAILED'
  | 'EXPIRED'
  | 'REVERSED'
  | 'PAID_WITH_PROBLEM'
  | 'OTHER';

export interface Pay1BillItem {
  name: string;
  quantity: number;
  total: number;
  order: string | null;
  /** a lab test that will not be done: rejected by the lab, stopped, or voided (it stays on a bill Pay1 holds) */
  stopped?: 'REJECTED' | 'STOPPED' | 'VOIDED' | null;
}

export interface Pay1BillStatus {
  bill: string;
  receiptNumber: string;
  billStatus: string;
  billVoided?: boolean;
  total: number;
  patientName: string | null;
  patientId: string | null;
  patientPhone: string | null;
  phoneIsNextOfKin: boolean;
  /** the PHC the bill belongs to (its Pay1 terminal is there) */
  phc?: string | null;
  visitPaymentMethod: string | null;
  pay1Visit?: boolean;
  /** Pay1 invoice uuid, for "Check payment now" */
  invoice?: string | null;
  pay1Status: Pay1InvoiceStatus | null;
  /** the bill number the patient gives at the Pay1 terminal (MH-…) */
  pay1InvoiceId: string | null;
  pay1Reference: string | null;
  pay1Amount?: number | null;
  dateSent?: string | null;
  expiresOn?: string | null;
  dateLastChecked?: string | null;
  attempts?: number | null;
  datePaid: string | null;
  paymentMethod: string | null;
  paymentReference: string | null;
  problem: string | null;
  problemKind?: Pay1ProblemKind | null;
  autoSend?: boolean;
  canSend?: boolean;
  canCheck?: boolean;
  items?: Array<Pay1BillItem>;
}

export const pay1StatusUrl = (query: string) => `${restBaseUrl}/billing/api/pay1/status?${query}`;

/** True for a bill of a visit paid with Pay1, or a bill that went to Pay1. */
export function isPay1Bill(status: Pay1BillStatus | null | undefined) {
  return Boolean(status && (status.pay1Visit || status.visitPaymentMethod === 'Pay1' || status.pay1Status));
}

/** Keep asking while the bill can still change: a Pay1 bill that is not paid, or still open on Pay1. */
export function needsRefresh(status: Pay1BillStatus | null | undefined) {
  return isPay1Bill(status) && (status.billStatus !== 'PAID' || status.pay1Status === 'PENDING');
}

function usePay1StatusList(query: string | null, refreshInterval: number) {
  const { data, error, isLoading, mutate } = useSWR<{ data: Array<Pay1BillStatus> }, Error>(
    query ? pay1StatusUrl(query) : null,
    openmrsFetch,
    { refreshInterval: (latest) => ((latest?.data ?? []).some(needsRefresh) ? refreshInterval : 0) },
  );
  return { statuses: data?.data ?? [], error, isLoading, mutate };
}

/** The Pay1 status of one bill (by receipt number or uuid); refreshes every 15 s while unpaid. */
export function usePay1Status(receiptNumber: string | null, refreshInterval = 15000) {
  const { statuses, error, isLoading, mutate } = usePay1StatusList(
    receiptNumber ? `bill=${encodeURIComponent(receiptNumber)}` : null,
    refreshInterval,
  );
  return { status: statuses[0] ?? null, error, isLoading, mutate };
}

/** The Pay1 status of a lab test's bill(s); refreshes every 15 s while unpaid. */
export function usePay1OrderStatus(orderUuid: string | null, refreshInterval = 15000) {
  return usePay1StatusList(orderUuid ? `order=${encodeURIComponent(orderUuid)}` : null, refreshInterval);
}

/** "Send to Pay1 now" / "Send again": hands the bill to Pay1 straight away. */
export function sendBillToPay1(billUuid: string) {
  return openmrsFetch(`${restBaseUrl}/billing/api/pay1/send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: { bill: billUuid },
  });
}

/** "Check payment now": asks Pay1 at once whether the bill was paid. */
export function checkPay1Payment(invoiceUuid: string) {
  return openmrsFetch(`${restBaseUrl}/billing/api/pay1/check`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: { invoice: invoiceUuid },
  });
}

/** The server's reason for a refused request, else the error's own message. */
export function reasonOf(error: unknown): string {
  const e = error as { responseBody?: { error?: string | { message?: string } }; message?: string };
  const body = e?.responseBody?.error;
  const text = typeof body === 'string' ? body : body?.message;
  return String(text ?? e?.message ?? '').replace(/^\[|\]$/g, '');
}

/** Network and connection errors become one plain sentence; Pay1's own refusals are already plain and stay. */
const UNREACHABLE =
  /^(The server could not connect to Pay1|Could not reach Pay1|The server cannot find|Pay1 did not answer in time|Secure \(https\) connection to Pay1 failed)/i;
/** Gap F: the PHC has no Pay1 Biller ID, so its bills cannot go to Pay1 (retrying will not help). */
export function isNotSetUp(problem: string | null | undefined): boolean {
  return /has no Pay1 Biller ID yet/i.test(problem ?? '');
}

export function plainSendProblem(problem: string | null | undefined, t: (key: string, fallback: string) => string) {
  const text = (problem ?? '').replace(/^Not sent:\s*/i, '').trim();
  if (isNotSetUp(text)) {
    return t(
      'pay1NotSetUp',
      'Pay1 is not set up at this PHC yet (it has no Pay1 Biller ID), so this bill cannot go to Pay1. Tell the administrator.',
    );
  }
  if (UNREACHABLE.test(text)) {
    return t('pay1Unreachable', 'MediHealth could not reach Pay1 just now (internet or Pay1 is down).');
  }
  return text;
}

/** The two amounts in the server's "Pay1 says COMPLETED for NGN x but the bill sent was NGN y" note, if it is one. */
export function mismatchAmounts(problem: string | null | undefined): { paid: number; bill: number } | null {
  const m = /COMPLETED for NGN ([\d.,]+) but the bill sent was NGN ([\d.,]+)/.exec(problem ?? '');
  if (!m) {
    return null;
  }
  const paid = Number(m[1].replace(/,/g, ''));
  const bill = Number(m[2].replace(/,/g, ''));
  return Number.isFinite(paid) && Number.isFinite(bill) ? { paid, bill } : null;
}
