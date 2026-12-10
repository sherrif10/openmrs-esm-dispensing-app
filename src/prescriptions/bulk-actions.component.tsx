import React, { useState } from 'react';
import { useSWRConfig } from 'swr';
import { Button, InlineLoading, InlineNotification } from '@carbon/react';
import { useTranslation } from 'react-i18next';
import { showSnackbar, useConfig, useSession } from '@openmrs/esm-framework';
import { type PharmacyConfig } from '../config-schema';
import { type MedicationRequestBundle, MedicationDispenseStatus, MedicationRequestFulfillerStatus } from '../types';
import { isBundleDispensable, isBundlePickable, markEncounterAsStale, revalidate } from '../utils';
import {
  updateMedicationRequestFulfillerStatus,
  updateOrderFulfillerDetails,
} from '../medication-request/medication-request.resource';
import {
  initiateMedicationDispenseBody,
  saveMedicationDispense,
  useProviders,
} from '../medication-dispense/medication-dispense.resource';
import {
  type DispenseQuantities,
  formatNaira,
  generatePharmacyBill,
  ordersAwaitingPayment,
  ordersMissingQuantity,
  parseQuantity,
  type PharmacyBillLine,
  prescriptionTotal,
  unbilledOrders,
} from '../medication-request/pharmacy-bill.resource';
import styles from './bulk-actions.scss';
import { plainSendProblem } from '../medication-request/pay1-status.resource';

interface BulkActionsProps {
  encounterUuid: string;
  bundles: Array<MedicationRequestBundle>;
  linesByOrder: Record<string, PharmacyBillLine>;
  /** MediHealth Pay1 visit: bill at Pick Order, and dispense only once the bill is paid */
  payBeforeDispense?: boolean;
  bills?: Record<string, { billStatus: string | null; paid: boolean }>;
  /** MediHealth: the quantities the pharmacy entered (price units), by order */
  quantities?: DispenseQuantities;
  /** the bill needs a quantity for every priced drug */
  requireQuantity?: boolean;
  pricesAvailable: boolean;
  onBillChanged: () => void;
  disabled: boolean;
}

/**
 * MediHealth bulk workflow for a whole prescription. Declined drugs are left out.
 * - Pick Order: every ordered drug moves to Picked in one click.
 * - Dispense Drugs: every picked drug is dispensed in one click (moving to Dispensed), and one bill is
 *   sent to the cashier for the dispensed drugs that have a price.
 * - Pay1 visits (payBeforeDispense): after Pick Order the pharmacy enters the quantities on the Picked tab and
 *   presses "Create Pay1 bill" (it goes to Pay1); Dispense Drugs stays locked until that bill is paid. The
 *   server refuses it too. (Until 9 Dec 2026 the Pay1 bill was made at Pick Order.)
 * - MediHealth (8 Dec 2026): every priced drug is billed at the quantity the pharmacy entered, in the unit
 *   its price is per, and dispensed at that quantity; the buttons that bill wait until each has one.
 */
const BulkActions: React.FC<BulkActionsProps> = ({
  encounterUuid,
  bundles,
  linesByOrder,
  payBeforeDispense = false,
  bills = {},
  quantities = {},
  requireQuantity = true,
  pricesAvailable,
  onBillChanged,
  disabled,
}) => {
  const { t } = useTranslation();
  const config = useConfig<PharmacyConfig>();
  const session = useSession();
  const providers = useProviders(config.dispenserProviderRoles);
  const { mutate } = useSWRConfig();
  const [busy, setBusy] = useState<'' | 'pick' | 'dispense' | 'bill'>('');

  const days = config.medicationRequestExpirationPeriodInDays;
  const toPick = bundles.filter((bundle) => isBundlePickable(bundle, days));
  const toDispense = bundles.filter((bundle) => isBundleDispensable(bundle, days));
  const total = prescriptionTotal(bundles, linesByOrder, quantities);
  // drugs that would go on a bill now but have no quantity typed yet
  const missing = (orderUuids: Array<string>) =>
    pricesAvailable && requireQuantity ? ordersMissingQuantity(orderUuids, linesByOrder, quantities) : [];
  const drugName = (uuid: string) => linesByOrder[uuid]?.drug ?? uuid;
  // Pick Order needs nothing: the quantity is entered after picking (MediHealth, 9 Dec 2026)
  const missingAtPick: Array<string> = [];
  const missingAtDispense = payBeforeDispense ? [] : missing(toDispense.map((bundle) => bundle.request.id));
  const user = session?.user?.person?.display ?? session?.user?.display;
  // Pay1: picked drugs still to pay for, and those of them not billed yet (picked before this rule)
  const awaitingPayment = payBeforeDispense
    ? ordersAwaitingPayment(
        toDispense.map((bundle) => bundle.request.id),
        linesByOrder,
        bills,
      )
    : [];
  const pickedUnbilled = payBeforeDispense
    ? unbilledOrders(
        toDispense.map((bundle) => bundle.request.id),
        linesByOrder,
      )
    : [];

  const billForPay1 = async (orderUuids: Array<string>) => {
    const toBill = unbilledOrders(orderUuids, linesByOrder);
    if (!toBill.length) {
      return;
    }
    try {
      const { data } = await generatePharmacyBill(encounterUuid, toBill, quantities);
      const pay1 = data?.pay1;
      if (pay1?.status === 'PENDING') {
        // sent straight away: the patient can pay at the terminal now
        showSnackbar({
          kind: 'success',
          title: t('billAtPay1', 'Sent to Pay1: bill {{id}}', { id: pay1.invoiceId }),
          subtitle: t(
            'payAtTerminal',
            '{{total}} — the patient pays at the Pay1 terminal. Dispense when it shows Paid.',
            {
              total: formatNaira(pay1.amount ?? data?.total),
            },
          ),
        });
      } else if (pay1?.status === 'FAILED') {
        showSnackbar({
          kind: 'warning',
          title: t('billNotAtPay1', 'Bill {{receipt}} created, not at Pay1 yet', { receipt: data?.receiptNumber }),
          subtitle: t('billRetrying', '{{problem}} MediHealth tries again by itself.', {
            problem: plainSendProblem(pay1.problem, t),
          }),
        });
      } else {
        showSnackbar({
          kind: 'success',
          title: t('billSentToPay1', 'Bill {{receipt}} goes to Pay1', { receipt: data?.receiptNumber }),
          subtitle: t('dispenseAfterPay1', '{{total}} — hand over the drugs after the patient has paid.', {
            total: formatNaira(data?.total),
          }),
        });
      }
    } catch (error) {
      showSnackbar({
        kind: 'error',
        title: t('errorCreatingBill', 'Could not create the bill'),
        subtitle: error?.message,
      });
    }
    onBillChanged();
  };

  const createPay1Bill = async () => {
    setBusy('bill');
    await billForPay1(pickedUnbilled);
    await revalidate(mutate, encounterUuid);
    setBusy('');
  };

  const pickOrder = async () => {
    setBusy('pick');
    markEncounterAsStale(encounterUuid);
    try {
      for (const bundle of toPick) {
        await updateOrderFulfillerDetails(
          bundle.request.id,
          MedicationRequestFulfillerStatus.in_progress,
          t('pickedBy', 'Picked by {{name}}', { name: user }),
        );
      }
      showSnackbar({
        kind: 'success',
        title: t('orderPicked', 'Order picked'),
        subtitle: t('drugsMovedToPicked', '{{count}} drug(s) moved to Picked', { count: toPick.length }),
      });
    } catch (error) {
      showSnackbar({
        kind: 'error',
        title: t('errorPickingOrder', 'Error picking the order'),
        subtitle: error?.message,
      });
    } finally {
      await revalidate(mutate, encounterUuid);
      setBusy('');
    }
  };

  const dispenseDrugs = async () => {
    setBusy('dispense');
    markEncounterAsStale(encounterUuid);
    const dispensed: Array<string> = [];
    try {
      for (const bundle of toDispense) {
        const body = initiateMedicationDispenseBody(bundle.request, session, providers, true);
        // dispensed at the billed / entered quantity, in the price unit (not the prescribed quantity)
        const line = linesByOrder[bundle.request.id];
        const dispensedQuantity = line?.billedQuantity ?? parseQuantity(quantities[bundle.request.id]);
        if (line?.priced && line.priceUnit && dispensedQuantity) {
          body.quantity = {
            value: dispensedQuantity,
            unit: line.priceUnit.display,
            code: line.priceUnit.uuid,
          };
        }
        await saveMedicationDispense(body, MedicationDispenseStatus.completed);
        await updateMedicationRequestFulfillerStatus(bundle.request.id, MedicationRequestFulfillerStatus.completed);
        dispensed.push(bundle.request.id);
      }
      showSnackbar({
        kind: 'success',
        title: t('drugsDispensed', 'Drugs dispensed'),
        subtitle: t('drugsMovedToDispensed', '{{count}} drug(s) moved to Dispensed', { count: dispensed.length }),
      });
    } catch (error) {
      showSnackbar({
        kind: 'error',
        title: t('errorDispensingDrugs', 'Error dispensing drugs'),
        subtitle: t('dispensedBeforeError', '{{count}} dispensed before the error: {{message}}', {
          count: dispensed.length,
          message: error?.message,
        }),
      });
    }
    // automated billing: one bill for the dispensed drugs that have a price
    const toBill = unbilledOrders(dispensed, linesByOrder);
    if (toBill.length) {
      try {
        const { data } = await generatePharmacyBill(encounterUuid, toBill, quantities);
        showSnackbar({
          kind: 'success',
          title: t('billSentToCashier', 'Bill {{receipt}} sent to the cashier', { receipt: data?.receiptNumber }),
          subtitle: formatNaira(data?.total),
        });
      } catch (error) {
        showSnackbar({
          kind: 'error',
          title: t('errorCreatingBill', 'Could not create the bill'),
          subtitle: error?.message,
        });
      }
    }
    onBillChanged();
    await revalidate(mutate, encounterUuid);
    setBusy('');
  };

  return (
    <div className={styles.bulkActions}>
      {pricesAvailable && (
        <p className={styles.total} data-testid="prescription-total">
          {t('prescriptionTotal', 'Total')}: <strong>{formatNaira(total)}</strong>
        </p>
      )}
      {awaitingPayment.length > 0 && (
        <InlineNotification
          kind="warning"
          lowContrast
          hideCloseButton
          data-testid="pay1-dispense-locked"
          title={t('pay1DispenseLockedTitle', 'Not paid yet')}
          subtitle={
            pickedUnbilled.length > 0
              ? t(
                  'pay1CreateBillFirst',
                  'Pay1 visit: create the Pay1 bill, then hand over the drugs once the patient has paid.',
                )
              : t(
                  'pay1DispenseUnlocksOncePaid',
                  'Pay1 visit: Dispense Drugs unlocks by itself once the bill is paid (see the Pay1 card above).',
                )
          }
        />
      )}
      {missingAtPick.length + missingAtDispense.length + (pickedUnbilled.length ? missing(pickedUnbilled).length : 0) >
        0 && (
        <InlineNotification
          kind="info"
          lowContrast
          hideCloseButton
          data-testid="quantity-needed"
          title={t('enterQuantities', 'Enter the quantity dispensed')}
          subtitle={t('enterQuantitiesFor', 'For: {{drugs}}', {
            drugs: Array.from(
              new Set([...missingAtPick, ...missingAtDispense, ...missing(pickedUnbilled)].map(drugName)),
            ).join(', '),
          })}
        />
      )}
      <div className={styles.buttons}>
        {toPick.length > 0 && (
          <Button
            kind="primary"
            onClick={() => void pickOrder()}
            disabled={disabled || Boolean(busy) || missingAtPick.length > 0}
            data-testid="pick-order">
            {busy === 'pick' ? (
              <InlineLoading description={t('picking', 'Picking...')} />
            ) : (
              t('pickOrder', 'Pick Order')
            )}
          </Button>
        )}
        {pickedUnbilled.length > 0 && (
          <Button
            kind="primary"
            data-testid="create-pay1-bill"
            onClick={() => void createPay1Bill()}
            disabled={disabled || Boolean(busy) || missing(pickedUnbilled).length > 0}>
            {busy === 'bill' ? (
              <InlineLoading description={t('creatingBill', 'Creating the bill...')} />
            ) : (
              t('createPay1Bill', 'Create Pay1 bill')
            )}
          </Button>
        )}
        {toDispense.length > 0 && (
          <Button
            kind="primary"
            onClick={() => void dispenseDrugs()}
            disabled={disabled || Boolean(busy) || awaitingPayment.length > 0 || missingAtDispense.length > 0}
            data-testid="dispense-drugs">
            {busy === 'dispense' ? (
              <InlineLoading description={t('dispensing', 'Dispensing...')} />
            ) : (
              t('dispenseDrugs', 'Dispense Drugs')
            )}
          </Button>
        )}
      </div>
    </div>
  );
};

export default BulkActions;
