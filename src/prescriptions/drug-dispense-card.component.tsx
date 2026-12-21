import React, { type ReactNode } from 'react';
import classNames from 'classnames';
import { useTranslation } from 'react-i18next';
import { Tile } from '@carbon/react';
import { type MedicationRequest } from '../types';
import {
  calculateIsFreeTextDosage,
  getDosageInstruction,
  getMedicationDisplay,
  getMedicationReferenceOrCodeableConcept,
  getQuantity,
  getRefillsAllowed,
} from '../utils';
import styles from './drug-dispense-card.scss';

interface DrugDispenseCardProps {
  request: MedicationRequest;
  status?: ReactNode;
  /** the line total shown top right (already formatted); null when the drug has no price */
  total?: string | null;
  /** "Dispensing" panel: price, unit and the quantity the pharmacy enters */
  dispensing?: ReactNode;
  /** left of the footer: "Picked from store" */
  footerStart?: ReactNode;
  /** right of the footer: Decline */
  footerEnd?: ReactNode;
  declined?: boolean;
}

/**
 * MediHealth (9 Dec 2026): one drug of the prescription on the Dispensing screen (bulk pick & dispense).
 * Drug name and total on top; what the doctor prescribed on the left; what the pharmacy hands over and its
 * price on the right; picked/decline at the bottom. Stacks on narrow screens.
 */
const DrugDispenseCard: React.FC<DrugDispenseCardProps> = ({
  request,
  status,
  total,
  dispensing,
  footerStart,
  footerEnd,
  declined,
}) => {
  const { t } = useTranslation();
  const dosage = getDosageInstruction(request.dosageInstruction);
  const freeText = calculateIsFreeTextDosage(dosage);
  const quantity = getQuantity(request);
  const refills = getRefillsAllowed(request);
  const dose = (dosage?.doseAndRate ?? [])
    .map((d) => `${d?.doseQuantity?.value ?? ''} ${d?.doseQuantity?.unit ?? ''}`.trim())
    .filter(Boolean)
    .join(', ');
  const duration = dosage?.timing?.repeat?.duration
    ? `${dosage.timing.repeat.duration} ${dosage.timing.repeat.durationUnit ?? ''}`.trim()
    : null;
  const rows: Array<[string, ReactNode]> = [];
  if (!freeText) {
    dose && rows.push([t('dose', 'Dose'), dose]);
    dosage?.route?.text && rows.push([t('route', 'Route'), dosage.route.text]);
    dosage?.timing?.code?.text && rows.push([t('frequency', 'Frequency'), dosage.timing.code.text]);
    duration && rows.push([t('duration', 'Duration'), duration]);
  }
  rows.push([
    t('prescribedQuantity', 'Prescribed'),
    quantity ? `${quantity.value} ${quantity.unit ?? ''}`.trim() : t('notGiven', 'not given'),
  ]);
  (refills || refills === 0) && rows.push([t('refills', 'Refills'), String(refills)]);

  return (
    <Tile className={classNames(styles.card, { [styles.declined]: declined })} data-testid="drug-card">
      <div className={styles.header}>
        <div className={styles.title}>
          {status}
          <h4 className={styles.drugName}>{getMedicationDisplay(getMedicationReferenceOrCodeableConcept(request))}</h4>
        </div>
        {total !== undefined && total !== null && (
          <div className={styles.headerTotal}>
            <span className={styles.totalLabel}>{t('lineTotalLabel', 'Line total')}</span>
            <span className={styles.totalValue} data-testid="card-total">
              {total}
            </span>
          </div>
        )}
      </div>
      <div className={styles.body}>
        <section className={styles.prescription} aria-label={t('prescription', 'Prescription')}>
          <h5 className={styles.sectionTitle}>{t('prescription', 'Prescription')}</h5>
          <dl className={styles.facts} data-testid="prescribed-quantity-facts">
            {rows.map(([label, value]) => (
              <React.Fragment key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </React.Fragment>
            ))}
          </dl>
          {dosage?.text && <p className={styles.note}>{dosage.text}</p>}
          {dosage?.additionalInstruction?.[0]?.text && (
            <p className={styles.note}>{dosage.additionalInstruction[0].text}</p>
          )}
        </section>
        {dispensing && (
          <section className={styles.dispensing} aria-label={t('dispensing', 'Dispensing')}>
            <h5 className={styles.sectionTitle}>{t('dispensing', 'Dispensing')}</h5>
            {dispensing}
          </section>
        )}
      </div>
      {(footerStart || footerEnd) && (
        <div className={styles.footer}>
          <div>{footerStart}</div>
          <div className={styles.footerEnd}>{footerEnd}</div>
        </div>
      )}
    </Tile>
  );
};

export default DrugDispenseCard;
