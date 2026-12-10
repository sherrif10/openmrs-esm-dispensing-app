import React, { useEffect, useRef } from 'react';
import { useSWRConfig } from 'swr';
import { usePay1Status } from '../medication-request/pay1-status.resource';
import Pay1BillCard from '../pay1/pay1-bill-card.component';

/**
 * MediHealth: the Pay1 card of one bill of this prescription (Pay1 bill number, amount, slip, check and
 * send), so the drugs are handed over only when it is paid. Refreshes every 15 seconds while unpaid;
 * shows nothing for bills of visits paid another way. When the bill turns paid (a check, or Pay1's
 * notice) the drug prices reload at once, so Dispense Drugs unlocks together with the card.
 */
const Pay1PaymentStatus: React.FC<{ receiptNumber: string }> = ({ receiptNumber }) => {
  const { status, mutate } = usePay1Status(receiptNumber);
  const { mutate: mutateAll } = useSWRConfig();
  const reloadPrices = () => mutateAll((key) => typeof key === 'string' && key.includes('/billing/api/pharmacy-bill'));
  const billStatus = status?.billStatus;
  const previous = useRef(billStatus);
  useEffect(() => {
    if (previous.current && previous.current !== billStatus && billStatus === 'PAID') {
      reloadPrices();
    }
    previous.current = billStatus;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [billStatus]);
  if (!status) {
    return null;
  }
  return (
    <Pay1BillCard
      status={status}
      context="pharmacy"
      onChanged={async () => {
        await mutate();
        reloadPrices();
      }}
    />
  );
};

export default Pay1PaymentStatus;
