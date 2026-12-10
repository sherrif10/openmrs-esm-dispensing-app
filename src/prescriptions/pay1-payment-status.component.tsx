import React from 'react';
import { usePay1Status } from '../medication-request/pay1-status.resource';
import Pay1BillCard from '../pay1/pay1-bill-card.component';

/**
 * MediHealth: the Pay1 card of one bill of this prescription (Pay1 bill number, amount, slip, check and
 * send), so the drugs are handed over only when it is paid. Refreshes every 15 seconds while unpaid;
 * shows nothing for bills of visits paid another way.
 */
const Pay1PaymentStatus: React.FC<{ receiptNumber: string }> = ({ receiptNumber }) => {
  const { status, mutate } = usePay1Status(receiptNumber);
  if (!status) {
    return null;
  }
  return <Pay1BillCard status={status} context="pharmacy" onChanged={() => mutate()} />;
};

export default Pay1PaymentStatus;
