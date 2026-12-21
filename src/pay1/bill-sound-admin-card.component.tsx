import React from 'react';
import { ClickableTile, Layer } from '@carbon/react';
import { ArrowRight } from '@carbon/react/icons';
import { useTranslation } from 'react-i18next';
import { useBillSoundInfo } from './bill-sound-settings.component';
import styles from './bill-sound-settings.scss';

/** MediHealth (21 Dec 2026): the "New bill sound" card on System Administration, for the system admin only. */
const BillSoundAdminCard: React.FC = () => {
  const { t } = useTranslation();
  const { info } = useBillSoundInfo();
  if (!info?.canChange) {
    return null;
  }
  return (
    <Layer>
      <ClickableTile
        className={styles.cardTile}
        href={`${window.spaBase}/bill-sound`}
        data-testid="bill-sound-admin-card">
        <div>
          <div className={styles.cardHeading}>{t('billSoundPageTitle', 'New bill sound')}</div>
          <div className={styles.cardContent}>
            {t('billSoundCardContent', 'Choose the sound staff hear when a new bill is made')}
          </div>
        </div>
        <ArrowRight size={16} />
      </ClickableTile>
    </Layer>
  );
};

export default BillSoundAdminCard;
