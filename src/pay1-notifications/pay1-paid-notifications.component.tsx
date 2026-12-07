import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, Tag } from '@carbon/react';
import { Notification } from '@carbon/react/icons';
import { useTranslation } from 'react-i18next';
import { formatDatetime, showSnackbar, useSession } from '@openmrs/esm-framework';
import { formatNaira } from '../medication-request/pharmacy-bill.resource';
import { loadSeen, openPay1Payment, type Pay1Paid, saveSeen, usePay1Paid } from './pay1-paid.resource';
import styles from './pay1-paid-notifications.scss';

function paidDate(p: Pay1Paid): Date | null {
  if (p.datePaid === null || p.datePaid === undefined) {
    return null;
  }
  const d = new Date(p.datePaid);
  return isNaN(d.getTime()) ? null : d;
}

export function itemsLine(p: Pay1Paid): string {
  return (p.items ?? []).map((item) => (item.quantity ? `${item.name} × ${item.quantity}` : item.name)).join(', ');
}

/**
 * MediHealth: the pharmacy's Pay1 bell. It shows the payments made on Pay1 at this PHC in the last
 * 24 hours (patient, drugs, amount), counts the ones not opened yet, pops up a message when a new one
 * arrives, and opens the patient's prescription when a notification is clicked.
 */
const Pay1PaidNotifications: React.FC = () => {
  const { t } = useTranslation();
  const session = useSession();
  const userUuid = session?.user?.uuid;
  const { payments, error } = usePay1Paid();
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState<Array<string>>(() => loadSeen(userUuid));
  const known = useRef<Set<string> | null>(null);
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => setSeen(loadSeen(userUuid)), [userUuid]);

  const unread = useMemo(() => payments.filter((p) => !seen.includes(p.invoiceId)), [payments, seen]);

  // a pop-up for each payment that arrives while the page is open (not for the ones already there)
  useEffect(() => {
    if (error) {
      return;
    }
    const ids = new Set(payments.map((p) => p.invoiceId));
    if (known.current) {
      payments
        .filter((p) => !known.current.has(p.invoiceId) && !seen.includes(p.invoiceId))
        .forEach((p) =>
          showSnackbar({
            kind: 'success',
            title: t('pay1PaymentReceived', 'Pay1 payment received'),
            subtitle: `${p.patientName ?? ''} — ${formatNaira(p.amount)} — ${itemsLine(p)}`,
            timeoutInMs: 8000,
          }),
        );
    }
    known.current = ids;
  }, [payments, error, seen, t]);

  const markSeen = useCallback(
    (ids: Array<string>) => {
      const next = Array.from(new Set([...seen, ...ids]));
      setSeen(next);
      saveSeen(userUuid, next);
    },
    [seen, userUuid],
  );

  // close on a click outside or Escape
  useEffect(() => {
    if (!open) {
      return;
    }
    const onClick = (e: MouseEvent) => {
      if (container.current && !container.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (error) {
    // no Pay1 on this server, or no right to see bills: no bell
    return null;
  }

  const openPayment = (p: Pay1Paid) => {
    markSeen([p.invoiceId]);
    setOpen(false);
    openPay1Payment({ patientId: p.patientId, patientName: p.patientName, dispensed: p.dispensed });
  };

  return (
    <div className={styles.container} ref={container}>
      <button
        type="button"
        className={styles.bell}
        aria-label={t('pay1Notifications', 'Pay1 payments ({{count}} new)', { count: unread.length })}
        aria-expanded={open}
        data-testid="pay1-bell"
        onClick={() => setOpen((o) => !o)}>
        <Notification size={24} />
        {unread.length > 0 && (
          <span className={styles.badge} data-testid="pay1-bell-count">
            {unread.length > 99 ? '99+' : unread.length}
          </span>
        )}
      </button>
      {open && (
        <div
          className={styles.panel}
          role="dialog"
          aria-label={t('pay1Payments', 'Pay1 payments')}
          data-testid="pay1-panel">
          <div className={styles.panelHeader}>
            <span className={styles.panelTitle}>{t('pay1PaymentsToday', 'Paid on Pay1 (last 24 hours)')}</span>
            {unread.length > 0 && (
              <Button kind="ghost" size="sm" onClick={() => markSeen(unread.map((p) => p.invoiceId))}>
                {t('markAllRead', 'Mark all as read')}
              </Button>
            )}
          </div>
          {payments.length === 0 ? (
            <p className={styles.empty}>{t('noPay1Payments', 'No Pay1 payments in the last 24 hours')}</p>
          ) : (
            <ul className={styles.list}>
              {payments.map((p) => {
                const isNew = !seen.includes(p.invoiceId);
                const when = paidDate(p);
                return (
                  <li key={p.invoiceId}>
                    <button
                      type="button"
                      className={`${styles.item} ${isNew ? styles.itemNew : ''}`}
                      data-testid="pay1-notification"
                      onClick={() => openPayment(p)}>
                      <span className={styles.itemTop}>
                        <span className={styles.patient}>
                          {isNew && <span className={styles.dot} aria-label={t('new', 'New')} />}
                          {p.patientName}
                          {p.patientId ? ` (${p.patientId})` : ''}
                        </span>
                        <span className={styles.amount}>{formatNaira(p.amount)}</span>
                      </span>
                      <span className={styles.drugs}>{itemsLine(p)}</span>
                      <span className={styles.itemBottom}>
                        <span className={styles.when}>
                          {when ? formatDatetime(when) : ''}
                          {p.receiptNumber ? ` · ${t('billNo', 'Bill {{receipt}}', { receipt: p.receiptNumber })}` : ''}
                        </span>
                        {p.problem ? (
                          <Tag type="red" size="sm">
                            {t('pay1CheckPayment', 'Check payment')}
                          </Tag>
                        ) : p.dispensed ? (
                          <Tag type="gray" size="sm">
                            {t('dispensed', 'Dispensed')}
                          </Tag>
                        ) : (
                          <Tag type="green" size="sm">
                            {t('readyToDispense', 'Ready to dispense')}
                          </Tag>
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};

export default Pay1PaidNotifications;
