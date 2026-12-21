import React, { useCallback, useEffect, useRef, useState } from 'react';
import { HeaderGlobalAction } from '@carbon/react';
import { Notification, NotificationOff } from '@carbon/react/icons';
import { useTranslation } from 'react-i18next';
import { openmrsFetch, restBaseUrl, showSnackbar, useSession } from '@openmrs/esm-framework';
import { formatNaira } from '../medication-request/pharmacy-bill.resource';
import {
  installSoundUnlock,
  isBillSoundMuted,
  isOwnBill,
  playBillSound,
  setBillSoundMuted,
  setBillSoundVersion,
} from './bill-sound';

/**
 * MediHealth (20 Dec 2026): rings a chime and shows a note whenever a new bill is made at the PHC the user
 * logged in at (lab, drugs, registration fee, any service), for staff who handle bills: lab, pharmacy,
 * records and cashiers. The bell in the top bar turns the sound off and on (kept in this browser).
 * Several tabs open: only one rings.
 * 21 Dec 2026: the feed also says which sound to ring (the system admin's upload, or the built-in chime).
 */
export interface NewBill {
  uuid: string;
  receiptNumber: string;
  invoiceId: string;
  patient: string | null;
  total: number;
  kind: 'lab' | 'drugs' | 'other';
  createdBy: string | null;
  pay1Visit: boolean;
}

const ALERTS = `${restBaseUrl}/billing/api/bill-alerts`;
const EVERY_MS = 10000;

const BillAlert: React.FC = () => {
  const { t } = useTranslation();
  const session = useSession();
  const user = session?.user?.uuid;
  const location = session?.sessionLocation?.uuid;
  const [muted, setMuted] = useState(isBillSoundMuted());
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;

  useEffect(() => installSoundUnlock(), []);

  const kindLabel = useCallback(
    (kind: NewBill['kind']) =>
      kind === 'lab'
        ? t('billKindLab', 'Lab tests')
        : kind === 'drugs'
          ? t('billKindDrugs', 'Drugs')
          : t('billKindOther', 'Fee / service'),
    [t],
  );

  const announce = useCallback(
    (all: Array<NewBill>) => {
      // a bill made in this tab already rang and said so
      const bills = all.filter((b) => !isOwnBill(b.uuid));
      if (!bills.length) {
        return;
      }
      if (!mutedRef.current) {
        playBillSound();
      }
      bills.slice(0, 3).forEach((b) =>
        showSnackbar({
          kind: 'info',
          isLowContrast: false,
          title: t('newBillTitle', 'New bill {{bill}}', { bill: b.invoiceId || b.receiptNumber }),
          subtitle: [b.patient, formatNaira(b.total), kindLabel(b.kind)].filter(Boolean).join(' · '),
          timeoutInMs: 30000,
        }),
      );
      if (bills.length > 3) {
        showSnackbar({
          kind: 'info',
          title: t('newBillsMore', '{{count}} more new bills', { count: bills.length - 3 }),
          subtitle: t('newBillsMoreHint', 'See them in Billing.'),
          timeoutInMs: 30000,
        });
      }
    },
    [kindLabel, t],
  );

  useEffect(() => {
    if (!user || !location || allowed === false) {
      return;
    }
    const shareKey = `mh.billAlert.${user}.${location}`;
    const shared = () => Number(window.localStorage.getItem(shareKey) ?? 0) || 0;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let after: number | null = null;
    const tick = async () => {
      try {
        if (after === null) {
          // start from the newest bill now: bills made before this page opened do not ring
          const res = await openmrsFetch<{ latest: number; sound?: string | null }>(ALERTS);
          setBillSoundVersion(res.data?.sound);
          after = Math.max(Number(res.data?.latest ?? 0), shared());
          window.localStorage.setItem(shareKey, String(Math.max(after, shared())));
          setAllowed(true);
        } else {
          const from = Math.max(after, shared());
          const res = await openmrsFetch<{ latest: number; bills: Array<NewBill>; sound?: string | null }>(
            `${ALERTS}?after=${from}`,
          );
          setBillSoundVersion(res.data?.sound);
          const latest = Number(res.data?.latest ?? from);
          after = Math.max(latest, from);
          if (latest > shared()) {
            // this tab saw them first: it rings, the others skip them
            window.localStorage.setItem(shareKey, String(latest));
            if (res.data?.bills?.length) {
              announce(res.data.bills);
            }
          }
        }
      } catch (e) {
        const status = (e as { response?: { status?: number } })?.response?.status;
        if (status === 403 || status === 404) {
          setAllowed(false);
          return;
        }
      }
      if (!stopped) {
        timer = setTimeout(tick, EVERY_MS);
      }
    };
    tick();
    return () => {
      stopped = true;
      if (timer) {
        clearTimeout(timer);
      }
    };
  }, [user, location, allowed === false, announce]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = () => {
    const next = !muted;
    setMuted(next);
    setBillSoundMuted(next);
    if (!next) {
      playBillSound(true); // let the user hear it is on
    }
    showSnackbar({
      kind: 'info',
      title: next ? t('billSoundOff', 'New bill sound off') : t('billSoundOn', 'New bill sound on'),
      subtitle: next
        ? t('billSoundOffHint', 'New bills still show a note. Click the bell to turn the sound on again.')
        : t('billSoundOnHint', 'A chime rings when a new bill is made at your PHC.'),
      timeoutInMs: 5000,
    });
  };

  if (!allowed) {
    return null;
  }
  const label = muted
    ? t('billSoundTurnOn', 'New bill sound is off. Click to turn it on')
    : t('billSoundTurnOff', 'New bill sound is on. Click to turn it off');
  return (
    <HeaderGlobalAction
      aria-label={label}
      tooltipAlignment="end"
      onClick={toggle}
      data-testid="bill-sound-toggle"
      data-muted={muted ? 'true' : 'false'}>
      {muted ? <NotificationOff size={20} /> : <Notification size={20} />}
    </HeaderGlobalAction>
  );
};

export default BillAlert;
