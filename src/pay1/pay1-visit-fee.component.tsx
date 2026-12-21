import React, { useState } from 'react';
import classNames from 'classnames';
import useSWR from 'swr';
import { Button, InlineLoading } from '@carbon/react';
import { useTranslation } from 'react-i18next';
import { openmrsFetch, restBaseUrl, showModal, showSnackbar, useVisit } from '@openmrs/esm-framework';
import { formatNaira } from '../medication-request/pharmacy-bill.resource';
import { needsRefresh, reasonOf, type Pay1BillStatus } from '../medication-request/pay1-status.resource';
import Pay1BillCard, { pay1View, toneOf } from './pay1-bill-card.component';
import styles from './pay1-bill-card.scss';

/** GET /billing/api/pay1/visit-fee?patient= */
export interface Pay1VisitFee {
  visit: string | null;
  due: boolean;
  /** why no fee is due: NO_VISIT, NOT_PAY1, WALK_IN, NON_PAYING */
  reason: string | null;
  canCreate: boolean;
  kind?: 'registration' | 'revisit';
  service?: string | null;
  serviceName?: string | null;
  price?: number | null;
  bill?: Pay1BillStatus | null;
  /** the visit's other Pay1 bills (lab tests, drugs) */
  bills: Array<Pay1BillStatus>;
}

const TAG = { paid: styles.tagPaid, waiting: styles.tagWaiting, problem: styles.tagProblem, idle: styles.tagIdle };

/**
 * MediHealth PHC patient flow (2026-12-17), patient chart: "Pay1 at this visit". At Records a new
 * patient pays the registration fee and a returning patient the revisit fee, through Pay1, before vital
 * signs: Records makes the Pay1 bill here (MediHealth decides which fee), prints the slip, and gives the
 * card when it shows Paid. Everyone also sees the visit's lab and drug bills. Shows nothing for a visit
 * that is not paid through Pay1.
 */
const Pay1VisitFeeCard: React.FC<{ patientUuid?: string; patient?: { id?: string } }> = ({ patientUuid, patient }) => {
  const { t } = useTranslation();
  const uuid = patientUuid ?? patient?.id ?? null;
  const [busy, setBusy] = useState(false);
  // the chart's open visit: asking again when a visit is started or ended here
  const { activeVisit } = useVisit(uuid);
  const { data, isLoading, mutate } = useSWR<{ data: Pay1VisitFee }, Error>(
    uuid ? `${restBaseUrl}/billing/api/pay1/visit-fee?patient=${uuid}&visit=${activeVisit?.uuid ?? 'none'}` : null,
    openmrsFetch,
    {
      refreshInterval: (latest) => {
        const f = latest?.data;
        const open = f && ((f.due && (!f.bill || needsRefresh(f.bill))) || (f.bills ?? []).some(needsRefresh));
        return open ? 15000 : 0;
      },
    },
  );
  const fee = data?.data;
  if (isLoading || !fee || !fee.visit) {
    return null;
  }
  const others = (fee.bills ?? []).filter((b) => pay1View(b) !== 'hidden');
  if (!fee.due && others.length === 0) {
    return null;
  }
  const kindLabel =
    fee.kind === 'registration'
      ? t('pay1FeeRegistration', 'Registration fee (new patient)')
      : t('pay1FeeRevisit', 'Revisit fee (returning patient)');

  const create = async () => {
    setBusy(true);
    try {
      const { data: made } = await openmrsFetch<Pay1BillStatus>(`${restBaseUrl}/billing/api/pay1/visit-fee`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: { visit: fee.visit },
      });
      showSnackbar({
        kind: 'success',
        isLowContrast: true,
        title: t('pay1FeeBillMade', 'Pay1 bill made'),
        subtitle: made?.pay1InvoiceId
          ? t('pay1FeeBillMadeDetail', 'Bill {{id}}: the patient pays at the Pay1 terminal.', {
              id: made.pay1InvoiceId,
            })
          : t('pay1FeeBillMadeNotSent', 'It goes to Pay1 in a moment.'),
      });
    } catch (error) {
      showSnackbar({
        kind: 'error',
        title: t('pay1FeeBillError', 'Could not make the Pay1 bill'),
        subtitle: reasonOf(error),
      });
    } finally {
      setBusy(false);
      mutate();
    }
  };

  const tagLabel = (b: Pay1BillStatus) => {
    const view = pay1View(b);
    const amount = formatNaira(b.pay1Amount ?? b.total);
    return {
      paid: t('pay1TagPaid', 'Paid'),
      paidCashier: t('pay1TagPaid', 'Paid'),
      paidProblem: t('pay1TagPaidCheck', 'Paid · check'),
      waiting: t('pay1TagWaiting', 'Pay1: not paid · {{amount}}', { amount }),
      mismatch: t('pay1TagMismatch', 'Pay1: wrong amount'),
      notSent: t('pay1TagNotSent', 'Pay1: not sent yet · {{amount}}', { amount }),
      failed: t('pay1TagFailed', 'Pay1: not sent'),
      expired: t('pay1TagExpired', 'Pay1: expired'),
      reversed: t('pay1TagReversed', 'Pay1: reversed'),
      hidden: '',
    }[view];
  };

  return (
    <div className={styles.visitFee} data-testid="pay1-visit-fee">
      <h4 className={styles.visitFeeTitle}>{t('pay1AtThisVisit', 'Pay1 at this visit')}</h4>
      {fee.due && (
        <div className={styles.visitFeeDue}>
          <p className={styles.visitFeeKind} data-testid="pay1-fee-kind">
            <strong>{kindLabel}</strong>
            {fee.serviceName ? ` · ${fee.serviceName}` : ''}
            {fee.price != null ? ` · ${formatNaira(fee.price)}` : ''}
          </p>
          {fee.bill ? (
            <Pay1BillCard status={fee.bill} context="records" onChanged={() => mutate()} />
          ) : !fee.service ? (
            <p className={styles.visitFeeNote} data-testid="pay1-fee-not-set-up">
              {t(
                'pay1FeeNotSetUp',
                'This fee is not set up yet: ask the administrator (Administration > Pay1 > Registration and revisit fees).',
              )}
            </p>
          ) : fee.canCreate ? (
            <div className={styles.visitFeeAction}>
              <p className={styles.visitFeeNote}>
                {t(
                  'pay1FeeNotBilledYet',
                  'Not billed yet. Make the Pay1 bill, print the slip, and give the card when it shows Paid.',
                )}
              </p>
              {busy ? (
                <InlineLoading description={t('pay1FeeMaking', 'Making the Pay1 bill...')} />
              ) : (
                <Button size="sm" kind="primary" onClick={create} data-testid="create-fee-bill">
                  {t('pay1CreateFeeBill', 'Create Pay1 bill')}
                </Button>
              )}
            </div>
          ) : (
            <p className={styles.visitFeeNote} data-testid="pay1-fee-not-billed">
              {t('pay1FeeNotBilled', 'Not paid yet: Records makes this Pay1 bill.')}
            </p>
          )}
        </div>
      )}
      {others.length > 0 && (
        <ul className={styles.visitFeeOthers} data-testid="pay1-visit-bills">
          {others.map((b) => (
            <li key={b.bill}>
              <span className={styles.visitFeeItems}>
                {(b.items ?? []).map((i) => i.name).join(', ') || b.receiptNumber}
              </span>
              <button
                type="button"
                className={classNames(styles.tag, TAG[toneOf(pay1View(b))])}
                onClick={() => {
                  const dispose = showModal('pay1-bill-modal', {
                    bill: b.bill,
                    context: 'records',
                    closeModal: () => dispose(),
                  });
                }}
                data-testid="pay1-visit-bill-tag">
                {tagLabel(b)}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export default Pay1VisitFeeCard;
