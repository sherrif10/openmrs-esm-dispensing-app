import React from 'react';
import classNames from 'classnames';
import { useTranslation } from 'react-i18next';
import { showModal } from '@openmrs/esm-framework';
import { formatNaira } from '../medication-request/pharmacy-bill.resource';
import { usePay1OrderStatus } from '../medication-request/pay1-status.resource';
import { pay1View, toneOf } from './pay1-bill-card.component';
import styles from './pay1-bill-card.scss';

const TAG = { paid: styles.tagPaid, waiting: styles.tagWaiting, problem: styles.tagProblem, idle: styles.tagIdle };

/**
 * MediHealth Pay1 (terminal flow), Laboratory > Tests ordered: one small tag per test of a Pay1 visit
 * ("Paid", "Pay1: not paid ₦1,000", ...). The tests ordered together share one bill (gap H), so the tag
 * says how many tests the amount covers ("Pay1: not paid ₦1,600 · 2 tests"). Clicking it opens the bill card: Pay1 bill number, slip, check
 * and send. Shows nothing for tests of visits paid another way or with nothing to pay. The test can be
 * picked only once the bill is paid (enforced by the server).
 */
const Pay1LabPaymentStatus: React.FC<{ order?: { uuid?: string } }> = ({ order }) => {
  const { t } = useTranslation();
  const { statuses } = usePay1OrderStatus(order?.uuid ?? null);
  const status = statuses.find((s) => pay1View(s) !== 'hidden');
  if (!status) {
    return null;
  }
  const view = pay1View(status);
  const amount = formatNaira(status.pay1Amount ?? status.total);
  // the visit's tests share one bill: say the amount covers them all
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
      order: order?.uuid,
      context: 'lab',
      closeModal: () => dispose(),
    });
  };
  return (
    <button
      type="button"
      className={classNames(styles.tag, TAG[toneOf(view)])}
      onClick={open}
      title={t('pay1OpenBill', 'Pay1 bill details')}
      data-testid="pay1-lab-tag">
      {label}
    </button>
  );
};

export default Pay1LabPaymentStatus;
