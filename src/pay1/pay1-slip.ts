import { type TFunction } from 'i18next';
import { formatNaira } from '../medication-request/pharmacy-bill.resource';
import { type Pay1BillStatus } from '../medication-request/pay1-status.resource';

/**
 * MediHealth Pay1: the payment slip handed to the patient. It carries what the PHC's Pay1 terminal needs
 * (the Pay1 bill number and the phone the bill is registered to) and what the patient pays for. Sized
 * for an 80 mm receipt printer; prints on A4 too.
 */

const escape = (value: unknown) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );

export function formatWhen(value: string | number | Date | null | undefined, withTime = true): string {
  if (value === null || value === undefined || value === '') {
    return '';
  }
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) {
    return '';
  }
  return d.toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  });
}

export function slipHtml(s: Pay1BillStatus, t: TFunction, now: Date = new Date()): string {
  const amount = s.pay1Amount ?? s.total;
  const phone = s.patientPhone
    ? s.patientPhone + (s.phoneIsNextOfKin ? ' ' + t('pay1NextOfKinShort', '(next of kin)') : '')
    : t('pay1NoPhone', 'no phone on record');
  const items = (s.items ?? [])
    .map(
      (i) =>
        `<tr><td>${escape(i.name)}${i.quantity ? ' × ' + escape(i.quantity) : ''}</td><td class="r">${escape(
          formatNaira(i.total),
        )}</td></tr>`,
    )
    .join('');
  const where = s.phc
    ? t('pay1SlipWhereAt', 'Pay at the {{phc}} Pay1 terminal, or in the Pay1 app.', { phc: s.phc })
    : t('pay1SlipWhere', 'Pay at the Pay1 terminal, or in the Pay1 app.');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escape(
    t('pay1Slip', 'Pay1 payment slip'),
  )}</title><style>
  @page { margin: 6mm; }
  body { font-family: Arial, Helvetica, sans-serif; color: #000; margin: 0; }
  .slip { width: 72mm; margin: 0 auto; font-size: 12px; line-height: 1.35; }
  .c { text-align: center; } .r { text-align: right; white-space: nowrap; }
  h1 { font-size: 15px; margin: 0; } h2 { font-size: 12px; margin: 2px 0 8px; font-weight: normal; }
  .title { border-top: 1px dashed #000; border-bottom: 1px dashed #000; padding: 4px 0; margin: 6px 0 8px;
    font-weight: bold; letter-spacing: 1px; text-align: center; }
  .label { font-size: 10px; text-transform: uppercase; letter-spacing: 0.5px; color: #333; }
  .number { font-size: 24px; font-weight: bold; letter-spacing: 1px; margin: 2px 0 6px; font-family: "Courier New", monospace; }
  .amount { font-size: 18px; font-weight: bold; margin: 2px 0 8px; }
  table { width: 100%; border-collapse: collapse; margin: 4px 0 8px; } td { padding: 1px 0; vertical-align: top; }
  .facts td:first-child { color: #333; width: 34%; }
  .note { border-top: 1px dashed #000; padding-top: 6px; margin-top: 6px; }
  .small { font-size: 10px; color: #333; }
</style></head><body><div class="slip">
  <div class="c"><h1>MediHealth</h1>${s.phc ? `<h2>${escape(s.phc)}</h2>` : ''}</div>
  <div class="title">${escape(t('pay1SlipTitle', 'PAY1 PAYMENT SLIP'))}</div>
  <div class="label">${escape(t('pay1BillNumber', 'Pay1 bill number'))}</div>
  <div class="number">${escape(s.pay1InvoiceId)}</div>
  <div class="label">${escape(t('pay1AmountToPay', 'Amount to pay'))}</div>
  <div class="amount">${escape(formatNaira(amount))}</div>
  <table class="facts">
    <tr><td>${escape(t('pay1Patient', 'Patient'))}</td><td>${escape(s.patientName)}${
      s.patientId ? ' (' + escape(s.patientId) + ')' : ''
    }</td></tr>
    <tr><td>${escape(t('pay1PhoneOnBill', 'Phone on the bill'))}</td><td>${escape(phone)}</td></tr>
    ${
      s.pay1Reference
        ? `<tr><td>${escape(t('pay1Reference', 'Pay1 reference'))}</td><td>${escape(s.pay1Reference)}</td></tr>`
        : ''
    }
    ${
      s.expiresOn
        ? `<tr><td>${escape(t('pay1PayBy', 'Pay by'))}</td><td>${escape(formatWhen(s.expiresOn, false))}</td></tr>`
        : ''
    }
  </table>
  ${items ? `<div class="label">${escape(t('pay1ItemsOnBill', 'On this bill'))}</div><table>${items}</table>` : ''}
  <div class="note">${escape(where)} ${escape(
    t('pay1SlipGive', 'Give the bill number and the phone number above.'),
  )}<div class="small">${escape(t('pay1SlipFee', 'Pay1 may add its own service fee.'))}</div></div>
  <p class="small c">${escape(t('pay1SlipPrinted', 'Printed {{when}}', { when: formatWhen(now) }))}</p>
</div></body></html>`;
}

/** Prints the slip from a hidden frame (no pop-up window to block). */
export function printPay1Slip(s: Pay1BillStatus, t: TFunction) {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.position = 'fixed';
  frame.style.width = '0';
  frame.style.height = '0';
  frame.style.border = '0';
  frame.style.right = '0';
  frame.style.bottom = '0';
  document.body.appendChild(frame);
  const doc = frame.contentDocument ?? frame.contentWindow?.document;
  if (!doc) {
    frame.remove();
    return;
  }
  doc.open();
  doc.write(slipHtml(s, t));
  doc.close();
  setTimeout(() => {
    try {
      frame.contentWindow?.focus();
      frame.contentWindow?.print();
    } finally {
      setTimeout(() => frame.remove(), 60000);
    }
  }, 150);
}
