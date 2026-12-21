import React, { useState } from 'react';
import classNames from 'classnames';
import { Button, InlineLoading } from '@carbon/react';
import { useTranslation } from 'react-i18next';
import { useSWRConfig } from 'swr';
import { showModal, showSnackbar } from '@openmrs/esm-framework';
import { formatNaira } from '../medication-request/pharmacy-bill.resource';
import { reasonOf, usePay1OrderStatus } from '../medication-request/pay1-status.resource';
import { anchorOrder, createLabBill, refreshLabRows, useLabBill } from '../medication-request/lab-bill.resource';
import { pay1View, toneOf } from './pay1-bill-card.component';
import { markOwnBill, playBillSound } from './bill-sound';
import styles from './pay1-bill-card.scss';

const TAG = { paid: styles.tagPaid, waiting: styles.tagWaiting, problem: styles.tagProblem, idle: styles.tagIdle };

/**
 * MediHealth Pay1, Laboratory > Tests ordered (one per test row of a Pay1 visit):
 * - not billed yet (20 Dec 2026, the lab makes the bill): the test's price; under the visit's last unbilled
 *   test the total and "Create Pay1 bill" (one bill for all the visit's unbilled tests, sent to Pay1 at once);
 * - billed: the Pay1 tag ("Paid", "Pay1: not paid ₦1,600 · 2 tests", ...) that opens the bill card (slip,
 *   check, send). The test can be picked only once its bill is paid (enforced by the server).
 * At a Pay1-only PHC a visit not started with Pay1 gets no bill: the reason is shown instead of the button.
 * Shows nothing for visits paid another way at other PHCs.
 */
const Pay1LabPaymentStatus: React.FC<{ order?: { uuid?: string } }> = ({ order }) => {
  const { t } = useTranslation();
  const orderUuid = order?.uuid ?? null;
  const { statuses } = usePay1OrderStatus(orderUuid);
  const { preview } = useLabBill(orderUuid);
  const [creating, setCreating] = useState(false);
  const { mutate } = useSWRConfig();
  const status = statuses.find((s) => pay1View(s) !== 'hidden');
  const mine = preview?.tests.find((x) => x.order === orderUuid) ?? null;
  const isAnchor = Boolean(preview && orderUuid && anchorOrder(preview) === orderUuid);

  const create = async () => {
    if (!orderUuid) {
      return;
    }
    setCreating(true);
    try {
      const bill = await createLabBill(orderUuid);
      markOwnBill(bill.uuid);
      playBillSound();
      const problem = bill.pay1?.problem;
      showSnackbar({
        kind: problem ? 'warning' : 'success',
        title: t('labBillCreated', 'Pay1 bill {{bill}} created', { bill: bill.invoiceId }),
        subtitle: problem
          ? t('labBillCreatedNotSent', '{{total}} for {{count}} test(s). Not at Pay1 yet: {{problem}}', {
              total: formatNaira(bill.total),
              count: bill.tests,
              problem,
            })
          : t('labBillCreatedSent', '{{total}} for {{count}} test(s). The patient pays it at the Pay1 terminal.', {
              total: formatNaira(bill.total),
              count: bill.tests,
            }),
        timeoutInMs: 8000,
      });
      await refreshLabRows(mutate);
      const dispose = showModal('pay1-bill-modal', {
        bill: bill.uuid,
        order: orderUuid,
        context: 'lab',
        closeModal: () => dispose(),
      });
    } catch (e) {
      showSnackbar({
        kind: 'error',
        title: t('labBillNotCreated', 'Bill not created'),
        subtitle: reasonOf(e),
        timeoutInMs: 10000,
      });
      refreshLabRows(mutate);
    } finally {
      setCreating(false);
    }
  };

  // ---- the bill exists: the Pay1 tag, as before
  let tag: React.ReactNode = null;
  if (status) {
    const view = pay1View(status);
    const amount = formatNaira(status.pay1Amount ?? status.total);
    const count = status.items?.length ?? 0;
    const label = {
      paid: t('pay1TagPaid', 'Paid'),
      paidCashier: t('pay1TagPaid', 'Paid'),
      paidProblem: t('pay1TagPaidCheck', 'Paid · check'),
      waiting:
        count > 1
          ? t('pay1TagWaitingTests', 'Pay1: not paid · {{amount}} · {{count}} tests', { amount, count })
          : t('pay1TagWaiting', 'Pay1: not paid · {{amount}}', { amount }),
      mismatch: t('pay1TagMismatch', 'Pay1: wrong amount'),
      notSent:
        count > 1
          ? t('pay1TagNotSentTests', 'Pay1: not sent yet · {{amount}} · {{count}} tests', { amount, count })
          : t('pay1TagNotSent', 'Pay1: not sent yet · {{amount}}', { amount }),
      failed: t('pay1TagFailed', 'Pay1: not sent'),
      expired: t('pay1TagExpired', 'Pay1: expired'),
      reversed: t('pay1TagReversed', 'Pay1: reversed'),
      hidden: '',
    }[view];
    const open = () => {
      const dispose = showModal('pay1-bill-modal', {
        bill: status.bill,
        order: orderUuid,
        context: 'lab',
        closeModal: () => dispose(),
      });
    };
    tag = (
      <button
        type="button"
        className={classNames(styles.tag, TAG[toneOf(view)])}
        onClick={open}
        title={t('pay1OpenBill', 'Pay1 bill details')}
        data-testid="pay1-lab-tag">
        {label}
      </button>
    );
  }

  // ---- not billed yet: the price (Pay1 visits where the lab makes the bill, or a refused visit)
  const pricesShown = Boolean(preview && (preview.refusal || (preview.pay1Visit && preview.byLab)));
  let price: React.ReactNode = null;
  if (pricesShown && mine && !mine.billed && !status) {
    price = (
      <span
        className={classNames(styles.tag, styles.tagIdle, styles.labPrice)}
        data-testid="lab-test-price"
        data-priced={mine.priced ? 'true' : 'false'}>
        {!mine.priced
          ? t('labTestNoPrice', 'No price · no charge')
          : mine.exempted
            ? t('labTestExempted', '{{price}} · exempted', { price: formatNaira(mine.price) })
            : t('labTestPriceNotBilled', '{{price}} · not billed yet', { price: formatNaira(mine.price) })}
      </span>
    );
  }

  let total: React.ReactNode = null;
  if (pricesShown && isAnchor && (preview.refusal || preview.unbilledCount > 0)) {
    total = (
      <div className={styles.labTotal} data-testid="lab-bill-total">
        {preview.refusal ? (
          <p className={styles.labRefusal} data-testid="lab-bill-refusal">
            {preview.refusal}
          </p>
        ) : (
          <>
            <span className={styles.labTotalText} data-testid="lab-bill-total-text">
              {t('labBillTotal', 'Total for {{count}} test(s): {{total}}', {
                count: preview.unbilledCount,
                total: formatNaira(preview.unbilledTotal),
              })}
            </span>
            {creating ? (
              <InlineLoading description={t('labBillCreating', 'Creating the bill...')} />
            ) : (
              <Button
                size="sm"
                kind="primary"
                disabled={!preview.canCreate}
                onClick={create}
                data-testid="lab-create-bill">
                {t('labCreateBill', 'Create Pay1 bill')}
              </Button>
            )}
            {!preview.canCreate && (
              <span className={styles.labHint}>
                {t('labBillOnlyLab', 'Only the lab or a cashier can create this bill.')}
              </span>
            )}
          </>
        )}
      </div>
    );
  }

  if (!tag && !price && !total) {
    return null;
  }
  return (
    <span className={styles.labPay1}>
      {tag}
      {price}
      {total}
    </span>
  );
};

export default Pay1LabPaymentStatus;
