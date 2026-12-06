import React from 'react';
import { InlineNotification } from '@carbon/react';
import { useTranslation } from 'react-i18next';
import { formatDatetime, parseDate } from '@openmrs/esm-framework';
import { formatNaira } from '../medication-request/pharmacy-bill.resource';
import { usePay1Status } from '../medication-request/pay1-status.resource';

/**
 * MediHealth: tells the pharmacist whether a bill of this prescription is paid on Pay1, so the drugs
 * are handed over only when it is. Refreshes every 15 seconds; shows nothing for bills that are not
 * Pay1 bills (cash and other payment methods).
 */
const Pay1PaymentStatus: React.FC<{ receiptNumber: string }> = ({ receiptNumber }) => {
  const { t } = useTranslation();
  const { status } = usePay1Status(receiptNumber);
  if (!status) {
    return null;
  }
  const bill = t('pay1Bill', 'Bill {{receipt}} ({{total}})', {
    receipt: status.receiptNumber,
    total: formatNaira(status.total),
  });
  // Who the Pay1 bill is for, so the pharmacist can confirm it with the patient before handing over drugs.
  const patientLine = [
    [status.patientName, status.patientId ? `(${status.patientId})` : null].filter(Boolean).join(' '),
    status.patientPhone
      ? status.phoneIsNextOfKin
        ? t('pay1PhoneNextOfKin', 'Pay1 phone {{phone}} (next of kin)', { phone: status.patientPhone })
        : t('pay1Phone', 'Pay1 phone {{phone}}', { phone: status.patientPhone })
      : t('pay1NoPhone', 'no phone on record'),
  ]
    .filter(Boolean)
    .join(' · ');
  const patient = (
    <div className="pay1-patient" data-testid="pay1-patient">
      <strong>{t('pay1Patient', 'Patient')}:</strong> {patientLine}
    </div>
  );
  if (status.pay1Status === 'COMPLETED') {
    const details = [
      status.datePaid ? formatDatetime(parseDate(status.datePaid)) : null,
      status.paymentMethod,
      status.paymentReference,
    ]
      .filter(Boolean)
      .join(' · ');
    return (
      <InlineNotification
        kind={status.problem ? 'warning' : 'success'}
        lowContrast
        hideCloseButton
        title={t('paidViaPay1', 'Paid via Pay1 ✓')}
        subtitle={`${bill}${details ? ' — ' + details : ''}${status.problem ? ' — ' + status.problem : ''}`}
        data-testid="pay1-status">
        {patient}
      </InlineNotification>
    );
  }
  if (status.pay1Status === 'PENDING') {
    return (
      <InlineNotification
        kind="warning"
        lowContrast
        hideCloseButton
        title={t('waitingForPay1', 'Waiting for Pay1 payment')}
        subtitle={t(
          'waitingForPay1Detail',
          '{{bill}} — the patient pays from their Pay1 account; this changes to Paid by itself.',
          { bill },
        )}
        data-testid="pay1-status">
        {patient}
      </InlineNotification>
    );
  }
  if (status.pay1Status === 'REVERSED' || status.pay1Status === 'FAILED') {
    return (
      <InlineNotification
        kind="error"
        lowContrast
        hideCloseButton
        title={
          status.pay1Status === 'REVERSED'
            ? t('pay1Reversed', 'Pay1 payment reversed')
            : t('pay1NotSent', 'Not sent to Pay1')
        }
        subtitle={`${bill}${status.problem ? ' — ' + status.problem : ''}`}
        data-testid="pay1-status">
        {patient}
      </InlineNotification>
    );
  }
  if (status.visitPaymentMethod === 'Pay1' && status.billStatus !== 'PAID') {
    return (
      <InlineNotification
        kind="info"
        lowContrast
        hideCloseButton
        title={t('pay1NotSentYet', 'Pay1 visit: bill not sent to Pay1 yet')}
        subtitle={t('pay1NotSentYetDetail', '{{bill}} — it goes to Pay1 within a few minutes.', { bill })}
        data-testid="pay1-status">
        {patient}
      </InlineNotification>
    );
  }
  return null;
};

export default Pay1PaymentStatus;
