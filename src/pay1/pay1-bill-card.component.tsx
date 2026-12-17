import React, { useState } from 'react';
import classNames from 'classnames';
import { Button } from '@carbon/react';
import { CheckmarkFilled, ErrorFilled, Information, Printer, Renew, Send, Time } from '@carbon/react/icons';
import { useTranslation } from 'react-i18next';
import { showSnackbar } from '@openmrs/esm-framework';
import { formatNaira } from '../medication-request/pharmacy-bill.resource';
import {
  checkPay1Payment,
  isNotSetUp,
  isPay1Bill,
  mismatchAmounts,
  plainSendProblem,
  reasonOf,
  sendBillToPay1,
  type Pay1BillStatus,
} from '../medication-request/pay1-status.resource';
import { formatWhen, printPay1Slip } from './pay1-slip';
import styles from './pay1-bill-card.scss';

/**
 * MediHealth Pay1 (terminal flow): what the pharmacy and the lab see about a bill of a Pay1 visit. While
 * the bill waits for payment it shows the Pay1 bill number and the phone the patient gives at the PHC's
 * Pay1 terminal, with a slip to print and "Check payment now". Problems are said plainly with what to do;
 * a bill that is not at Pay1 can be sent from here.
 */
export type Pay1View =
  | 'hidden'
  | 'notSent'
  | 'failed'
  | 'waiting'
  | 'mismatch'
  | 'paid'
  | 'paidCashier'
  | 'paidProblem'
  | 'expired'
  | 'reversed';

export function pay1View(s: Pay1BillStatus | null | undefined): Pay1View {
  if (!isPay1Bill(s) || s.billVoided) {
    return 'hidden';
  }
  // gap G: a bill that costs NGN 0 has nothing to pay, so it never goes to Pay1
  if (s.pay1Status !== 'COMPLETED' && s.pay1Status !== 'REVERSED' && s.billStatus !== 'PAID' && Number(s.total) <= 0) {
    return 'hidden';
  }
  if (s.pay1Status === 'REVERSED') {
    return 'reversed';
  }
  if (s.pay1Status === 'COMPLETED') {
    return s.problem ? 'paidProblem' : 'paid';
  }
  if (s.billStatus === 'PAID') {
    return 'paidCashier';
  }
  switch (s.pay1Status) {
    case 'PENDING':
      return s.problemKind === 'AMOUNT_MISMATCH' ? 'mismatch' : 'waiting';
    case 'EXPIRED':
      return 'expired';
    case 'FAILED':
      return 'failed';
    default:
      return 'notSent';
  }
}

export type Pay1Tone = 'waiting' | 'paid' | 'problem' | 'idle';

export const toneOf = (view: Pay1View): Pay1Tone =>
  view === 'paid' || view === 'paidCashier'
    ? 'paid'
    : view === 'waiting' || view === 'paidProblem'
      ? 'waiting'
      : view === 'notSent'
        ? 'idle'
        : 'problem';

const ICONS = { waiting: Time, paid: CheckmarkFilled, problem: ErrorFilled, idle: Information };

interface Pay1BillCardProps {
  status: Pay1BillStatus;
  /** pharmacy: drugs are handed over after payment; lab: the test starts after payment; records: the card is given after payment */
  context?: 'pharmacy' | 'lab' | 'records';
  /** called after a send or a check, to reload the status */
  onChanged?: () => void;
  /** lab: the test the card was opened from, marked in the list of tests on the bill */
  order?: string;
}

const Pay1BillCard: React.FC<Pay1BillCardProps> = ({ status: s, context = 'pharmacy', onChanged, order }) => {
  const { t } = useTranslation();
  const [busy, setBusy] = useState<'' | 'send' | 'check'>('');
  const view = pay1View(s);
  if (view === 'hidden') {
    return null;
  }
  const tone = toneOf(view);
  const Icon = ICONS[tone];
  const amount = s.pay1Amount ?? s.total;
  const phc = s.phc || t('pay1ThisPhc', 'this PHC');
  const after =
    context === 'lab'
      ? t('pay1LabAfter', 'Start the test when this shows Paid.')
      : context === 'records'
        ? t('pay1RecordsAfter', 'Give the patient the card (on to vital signs) when this shows Paid.')
        : t('pay1PharmacyAfter', 'Hand over the drugs when this shows Paid.');
  const reason = plainSendProblem(s.problem, t);

  const titles: Record<Exclude<Pay1View, 'hidden'>, string> = {
    notSent: t('pay1TitleNotSent', 'Not at Pay1 yet'),
    failed: t('pay1TitleFailed', 'Not sent to Pay1'),
    waiting: t('pay1TitleWaiting', 'Waiting for Pay1 payment'),
    mismatch: t('pay1TitleMismatch', 'Wrong amount paid on Pay1'),
    paid: t('pay1TitlePaid', 'Paid via Pay1'),
    paidCashier: t('pay1TitlePaidCashier', 'Paid at the cashier'),
    paidProblem: t('pay1TitlePaidProblem', 'Paid via Pay1 — needs a check'),
    expired: t('pay1TitleExpired', 'Pay1 bill expired'),
    reversed: t('pay1TitleReversed', 'Pay1 payment reversed'),
  };
  const retrying = s.autoSend && (s.attempts ?? 0) < 6;
  const hints: Record<Exclude<Pay1View, 'hidden'>, string> = {
    notSent: s.autoSend
      ? t(
          'pay1HintNotSentAuto',
          'It goes to Pay1 by itself in a few minutes. Send it now if the patient is ready to pay.',
        )
      : t('pay1HintNotSent', 'Send it to Pay1 so the patient can pay at the terminal.'),
    failed: isNotSetUp(s.problem)
      ? t(
          'pay1HintNotSetUpNoCash',
          'Pay1 is not set up at this PHC yet: ask your Officer-in-Charge or the administrator.',
        )
      : retrying
        ? t('pay1HintFailedRetry', 'MediHealth tries again by itself. You can also send it again now.')
        : t('pay1HintFailedNoCash', 'Send it again. If it still fails, ask your Officer-in-Charge.'),
    waiting: t(
      'pay1HintWaiting',
      'The patient pays at the {{phc}} Pay1 terminal with the bill number and phone below, or in the Pay1 app. {{after}}',
      { phc, after },
    ),
    mismatch:
      context === 'records'
        ? t(
            'pay1HintMismatchRecords',
            'It is not marked paid. Do not give the card yet: ask your Officer-in-Charge to check it with Pay1.',
          )
        : context === 'lab'
          ? t(
              'pay1HintMismatchLab',
              'It is not marked paid. Do not start the test yet: ask your Officer-in-Charge to check it with Pay1.',
            )
          : t(
              'pay1HintMismatch',
              'It is not marked paid. Do not hand over the drugs yet: ask your Officer-in-Charge to check it with Pay1.',
            ),
    paid: [
      s.datePaid ? formatWhen(s.datePaid) : null,
      s.paymentMethod,
      s.paymentReference ? t('pay1Ref', 'ref. {{ref}}', { ref: s.paymentReference }) : null,
    ]
      .filter(Boolean)
      .join(' · '),
    paidCashier: t('pay1HintPaidCashier', 'This bill was paid in MediHealth, not on Pay1.'),
    paidProblem: s.problem ?? '',
    expired: t(
      'pay1HintExpiredNoCash',
      'It was not paid in time, so it was closed. Ask your Officer-in-Charge: a new bill is needed.',
    ),
    reversed: t(
      'pay1HintReversedNoCash',
      'Pay1 took this payment back. The patient must pay again on Pay1 before anything is handed over: ask your Officer-in-Charge.',
    ),
  };

  const showNumber = view === 'waiting' || view === 'mismatch' || view === 'expired' || view === 'paidProblem';
  const lastChecked = s.dateLastChecked ? formatWhen(s.dateLastChecked) : null;

  const send = async () => {
    setBusy('send');
    try {
      const { data } = await sendBillToPay1(s.bill);
      const sent = data as { status?: string; invoiceId?: string; lastError?: string };
      if (sent?.status === 'FAILED') {
        showSnackbar({
          kind: 'error',
          isLowContrast: true,
          title: t('pay1SendFailed', 'Pay1 did not take the bill'),
          subtitle: plainSendProblem(sent.lastError, t),
        });
      } else {
        showSnackbar({
          kind: 'success',
          isLowContrast: true,
          title: t('pay1Sent', 'Sent to Pay1'),
          subtitle: t('pay1SentDetail', 'Pay1 bill number {{id}}', { id: sent?.invoiceId ?? '' }),
        });
      }
    } catch (error) {
      showSnackbar({ kind: 'error', title: t('pay1SendError', 'Could not send to Pay1'), subtitle: reasonOf(error) });
    } finally {
      setBusy('');
      onChanged?.();
    }
  };

  const check = async () => {
    setBusy('check');
    try {
      const { data } = await checkPay1Payment(s.invoice);
      const checked = data as { status?: string; lastError?: string | null };
      const wrongAmount = checked?.status === 'PENDING' && mismatchAmounts(checked?.lastError) !== null;
      if (wrongAmount) {
        showSnackbar({
          kind: 'error',
          title: t('pay1TitleMismatch', 'Wrong amount paid on Pay1'),
          subtitle: t(
            'pay1CheckMismatchDetail',
            'It is not marked paid: ask your Officer-in-Charge to check it with Pay1.',
          ),
        });
        return;
      }
      showSnackbar({
        kind: checked?.status === 'COMPLETED' ? 'success' : 'info',
        isLowContrast: true,
        title:
          checked?.status === 'COMPLETED' ? t('pay1CheckPaid', 'Paid via Pay1') : t('pay1CheckNotYet', 'Not paid yet'),
        subtitle:
          checked?.status === 'COMPLETED'
            ? t('pay1CheckPaidDetail', 'Pay1 confirmed the payment.')
            : t('pay1CheckNotYetDetail', 'Pay1 has no payment for this bill yet.'),
      });
    } catch (error) {
      showSnackbar({ kind: 'error', title: t('pay1CheckError', 'Could not ask Pay1'), subtitle: reasonOf(error) });
    } finally {
      setBusy('');
      onChanged?.();
    }
  };

  // lab (gap H): the visit's tests share one bill; list them when there is more than one, or one will not be done
  const items = s.items ?? [];
  const stoppedItems = items.filter((i) => i.stopped);
  const showItems = context === 'lab' && (items.length > 1 || stoppedItems.length > 0);
  const stoppedLabels: Record<string, string> = {
    REJECTED: t('pay1ItemRejected', 'Rejected by the lab'),
    STOPPED: t('pay1ItemStopped', 'Stopped'),
    VOIDED: t('pay1ItemVoided', 'Cancelled'),
  };

  const mismatch = view === 'mismatch' ? mismatchAmounts(s.problem) : null;
  let alert: React.ReactNode = null;
  if (view === 'failed' && reason) {
    alert = reason;
  } else if (view === 'mismatch') {
    alert = mismatch
      ? t('pay1MismatchAmounts', 'Paid on Pay1: {{paid}} · Bill: {{bill}}', {
          paid: formatNaira(mismatch.paid),
          bill: formatNaira(mismatch.bill),
        })
      : s.problem;
  } else if (view === 'waiting' && s.problemKind === 'OTHER') {
    alert = s.problem;
  } else if (view === 'paidCashier' && s.pay1Status === 'PENDING') {
    alert = t('pay1StillOpen', 'Its Pay1 bill {{id}} is still open: tell the patient not to pay it on Pay1 as well.', {
      id: s.pay1InvoiceId,
    });
  }

  return (
    <section className={classNames(styles.card, styles[tone])} data-testid="pay1-card" aria-live="polite">
      <div className={styles.header}>
        <span className={styles.icon}>
          <Icon size={20} />
        </span>
        <div className={styles.headline}>
          <h4 className={styles.title} data-testid="pay1-status">
            {titles[view]}
          </h4>
          {hints[view] && <p className={styles.hint}>{hints[view]}</p>}
        </div>
        <div className={styles.amount} data-testid="pay1-amount">
          {formatNaira(amount)}
        </div>
      </div>

      {showNumber && s.pay1InvoiceId && (
        <div className={styles.number}>
          <span className={styles.label}>{t('pay1BillNumber', 'Pay1 bill number')}</span>
          <span className={styles.billNumber} data-testid="pay1-bill-number">
            {s.pay1InvoiceId}
          </span>
          {s.pay1Reference && (
            <span className={styles.reference}>{t('pay1RefLong', 'Pay1 ref. {{ref}}', { ref: s.pay1Reference })}</span>
          )}
        </div>
      )}

      <dl className={styles.facts}>
        <dt>{t('pay1Patient', 'Patient')}</dt>
        <dd data-testid="pay1-patient">{[s.patientName, s.patientId].filter(Boolean).join(' · ') || '—'}</dd>
        {view !== 'paid' && view !== 'paidCashier' && (
          <>
            <dt>{t('pay1PhoneOnBill', 'Phone on the bill')}</dt>
            <dd data-testid="pay1-phone">
              {s.patientPhone
                ? s.patientPhone + (s.phoneIsNextOfKin ? ' ' + t('pay1NextOfKinShort', '(next of kin)') : '')
                : t('pay1NoPhone', 'no phone on record')}
            </dd>
          </>
        )}
        {view === 'paid' || view === 'paidCashier' ? (
          <>
            <dt>{t('pay1BillLabel', 'Bill')}</dt>
            <dd>{s.pay1InvoiceId ?? s.receiptNumber}</dd>
          </>
        ) : null}
      </dl>

      {showItems && (
        <div className={styles.items} data-testid="pay1-items">
          <span className={styles.label}>{t('pay1TestsOnBill', 'Tests on this bill')}</span>
          <ul>
            {items.map((i, n) => (
              <li key={i.order ?? n} className={classNames(i.stopped && styles.itemStopped)} data-testid="pay1-item">
                <span className={styles.itemName}>
                  {i.name}
                  {order && i.order === order && (
                    <span className={styles.thisTest}> {t('pay1ThisTest', '(this test)')}</span>
                  )}
                </span>
                {i.stopped && <span className={styles.stoppedTag}>{stoppedLabels[i.stopped] ?? i.stopped}</span>}
                <span className={styles.itemAmount}>{formatNaira(i.total)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {context === 'lab' && stoppedItems.length > 0 && (
        <p className={styles.warn} data-testid="pay1-stopped-note">
          {t(
            'pay1StoppedOnBill',
            '{{tests}} will not be done, but a bill at Pay1 cannot be changed, so it stays on this bill. Ask your Officer-in-Charge about a refund for it.',
            { tests: stoppedItems.map((i) => i.name).join(', ') },
          )}
        </p>
      )}

      {alert && (
        <p className={styles.alert} data-testid="pay1-problem">
          {alert}
        </p>
      )}
      {view === 'waiting' && s.problemKind === 'CHECK_FAILED' && (
        <p className={styles.note} data-testid="pay1-note">
          {t('pay1CouldNotReach', 'Pay1 could not be reached just now. MediHealth keeps asking.')}
        </p>
      )}

      {(view === 'waiting' || s.canCheck || s.canSend) && (
        <div className={styles.actions}>
          {view === 'waiting' && (
            <Button kind="tertiary" size="sm" renderIcon={Printer} onClick={() => printPay1Slip(s, t)}>
              {t('pay1PrintSlip', 'Print slip')}
            </Button>
          )}
          {s.canCheck && s.invoice && (
            <Button kind="ghost" size="sm" renderIcon={Renew} disabled={busy !== ''} onClick={check}>
              {busy === 'check' ? t('pay1Checking', 'Asking Pay1…') : t('pay1CheckNow', 'Check payment now')}
            </Button>
          )}
          {s.canSend && (
            <Button kind="primary" size="sm" renderIcon={Send} disabled={busy !== ''} onClick={send}>
              {busy === 'send'
                ? t('pay1Sending', 'Sending…')
                : view === 'failed'
                  ? t('pay1SendAgain', 'Send again')
                  : t('pay1SendNow', 'Send to Pay1 now')}
            </Button>
          )}
          {lastChecked && (view === 'waiting' || view === 'mismatch') && (
            <span className={styles.checked}>{t('pay1LastChecked', 'Checked {{when}}', { when: lastChecked })}</span>
          )}
        </div>
      )}
    </section>
  );
};

export default Pay1BillCard;
