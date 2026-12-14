import useSWR from 'swr';
import { openmrsFetch, restBaseUrl } from '@openmrs/esm-framework';
import { type MedicationRequestBundle } from '../types';
import { isBundleDeclined } from '../utils';

/**
 * Drug prices of a prescription, from the MediHealth billing module's pharmacy bill API: one line per
 * drug order with the quantity, the unit price from billing and the total, and whether it is billed.
 */
export interface PharmacyBillLine {
  order: string;
  orderNumber?: string;
  drug: string;
  quantity: number;
  quantityUnits?: string;
  unitPrice: number | null;
  total: number | null;
  priced: boolean;
  billed: string | null;
  /** MediHealth: the doctor's quantity, for reference only (not used for the price) */
  prescribedQuantity?: number | null;
  prescribedUnit?: string | null;
  /** what one unit of the price is (Tablet, Strip, Pack...); null when not set yet */
  priceUnit?: PriceUnit | null;
  /** billable service whose price unit the pharmacy can set here (null: it comes from the stock item) */
  priceUnitService?: string | null;
  /** the prescribed quantity when it is already in the price unit */
  suggestedQuantity?: number | null;
  /** quantity on the bill, once billed */
  billedQuantity?: number | null;
}

export interface PriceUnit {
  uuid: string;
  display: string;
}

export interface PharmacyBill {
  encounter: string;
  lines: Array<PharmacyBillLine>;
  unbilledTotal: number;
  /** MediHealth Pay1: the visit is paid with Pay1 */
  pay1Visit?: boolean;
  /** MediHealth Pay1: bill at Pick Order, dispense only once the bill is paid */
  payBeforeDispense?: boolean;
  /** state of each bill the lines are on, by receipt number */
  bills?: Record<string, { billStatus: string | null; paid: boolean }>;
  /** MediHealth: the pharmacy must enter the dispensed quantity of each drug it bills */
  requireQuantity?: boolean;
}

export function pharmacyBillUrl(encounterUuid: string) {
  return `${restBaseUrl}/billing/api/pharmacy-bill?encounter=${encounterUuid}`;
}

export function usePharmacyBill(encounterUuid: string) {
  const { data, error, isLoading, mutate } = useSWR<{ data: PharmacyBill }, Error>(
    encounterUuid ? pharmacyBillUrl(encounterUuid) : null,
    openmrsFetch,
    // a Pay1 visit waits for the patient's payment: refresh so Dispense Drugs unlocks by itself
    { refreshInterval: (latest) => (latest?.data?.payBeforeDispense ? 15000 : 0) },
  );
  const linesByOrder: Record<string, PharmacyBillLine> = {};
  (data?.data?.lines ?? []).forEach((line) => (linesByOrder[line.order] = line));
  return {
    linesByOrder,
    payBeforeDispense: Boolean(data?.data?.payBeforeDispense),
    bills: data?.data?.bills ?? {},
    requireQuantity: data?.data?.requireQuantity !== false,
    error,
    isLoading,
    mutate,
  };
}

/**
 * MediHealth Pay1: the drugs that may not be handed over yet: priced and either not billed or on a bill
 * that is not paid. Drugs without a price have nothing to pay.
 */
export function ordersAwaitingPayment(
  orderUuids: Array<string>,
  linesByOrder: Record<string, PharmacyBillLine>,
  bills: Record<string, { paid: boolean }>,
) {
  return orderUuids.filter((uuid) => {
    const line = linesByOrder[uuid];
    return line?.priced && (!line.billed || !bills[line.billed]?.paid);
  });
}

/** The quantities the pharmacy typed, by order uuid (as typed). */
export type DispenseQuantities = Record<string, string>;

/** A whole number from 1 to 9999, or null. */
export function parseQuantity(value: string | number | null | undefined): number | null {
  const text = String(value ?? '').trim();
  if (!/^\d{1,4}$/.test(text)) {
    return null;
  }
  const n = Number(text);
  return n >= 1 && n <= 9999 ? n : null;
}

/**
 * Creates one pending bill for the given drug orders and sends it to the cashier, each drug at the
 * quantity the pharmacy entered (in the drug's price unit).
 */
export function generatePharmacyBill(
  encounterUuid: string,
  orderUuids: Array<string>,
  quantities: DispenseQuantities = {},
) {
  const chosen: Record<string, number> = {};
  orderUuids.forEach((uuid) => {
    const q = parseQuantity(quantities[uuid]);
    if (q !== null) {
      chosen[uuid] = q;
    }
  });
  return openmrsFetch<{
    receiptNumber: string;
    total: number;
    cashPoint?: string;
    /** MediHealth Pay1: what Pay1 said when the bill of a Pay1 visit was sent straight away */
    pay1?: { status: string; invoiceId: string; reference?: string; amount?: number; problem?: string };
  }>(`${restBaseUrl}/billing/api/pharmacy-bill`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: { encounter: encounterUuid, orders: orderUuids, quantities: chosen },
  });
}

/** Priced, not billed, and no valid quantity typed yet: these block the bill. */
export function ordersMissingQuantity(
  orderUuids: Array<string>,
  linesByOrder: Record<string, PharmacyBillLine>,
  quantities: DispenseQuantities,
) {
  return unbilledOrders(orderUuids, linesByOrder).filter((uuid) => parseQuantity(quantities[uuid]) === null);
}

/** Line total: billed lines as billed, others at the typed quantity (0 until one is typed). */
export function lineTotal(line: PharmacyBillLine | undefined, quantities: DispenseQuantities): number {
  if (!line?.priced) {
    return 0;
  }
  if (line.billed) {
    return Number(line.total ?? 0);
  }
  const q = parseQuantity(quantities[line.order]);
  return q === null ? 0 : q * Number(line.unitPrice ?? 0);
}

export function usePriceUnits() {
  const { data } = useSWR<{ data: { units: Array<PriceUnit> } }, Error>(
    `${restBaseUrl}/billing/api/price-units`,
    openmrsFetch,
  );
  return data?.data?.units ?? [];
}

/** Saves what one unit of a billable service's price is. */
export function savePriceUnit(serviceUuid: string, unitUuid: string) {
  return openmrsFetch(`${restBaseUrl}/billing/api/price-units`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: { service: serviceUuid, unit: unitUuid },
  });
}

export function formatNaira(amount: number | null | undefined): string {
  return '₦' + Number(amount ?? 0).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Total of the prescription's priced drugs, leaving out the declined ones. */
export function prescriptionTotal(
  bundles: Array<MedicationRequestBundle>,
  linesByOrder: Record<string, PharmacyBillLine>,
  quantities: DispenseQuantities = {},
): number {
  return (bundles ?? [])
    .filter((bundle) => !isBundleDeclined(bundle))
    .reduce((sum, bundle) => sum + lineTotal(linesByOrder[bundle.request.id], quantities), 0);
}

/** Orders that can still go on a bill: priced and not billed yet. */
export function unbilledOrders(orderUuids: Array<string>, linesByOrder: Record<string, PharmacyBillLine>) {
  return orderUuids.filter((uuid) => linesByOrder[uuid]?.priced && !linesByOrder[uuid]?.billed);
}
