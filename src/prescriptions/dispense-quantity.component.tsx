import React, { useState } from 'react';
import { Button, InlineLoading, NumberInput, Select, SelectItem, Tag } from '@carbon/react';
import { useTranslation } from 'react-i18next';
import { showSnackbar } from '@openmrs/esm-framework';
import {
  formatNaira,
  lineTotal,
  parseQuantity,
  type DispenseQuantities,
  type PharmacyBillLine,
  type PriceUnit,
  savePriceUnit,
} from '../medication-request/pharmacy-bill.resource';
import styles from './dispense-quantity.scss';

interface DispenseQuantityProps {
  line: PharmacyBillLine;
  /** the pharmacy can still enter the quantity (picked, priced, not billed, not declined, not finished) */
  editable: boolean;
  /** still on the Ordered tab: nothing can be entered until the order is picked */
  locked?: boolean;
  declined: boolean;
  quantities: DispenseQuantities;
  onQuantityChange: (orderUuid: string, value: string) => void;
  units: Array<PriceUnit>;
  /** after the price unit was saved: reload the prices */
  onUnitSaved: () => void;
}

/**
 * MediHealth (8 Dec 2026, layout 9 Dec): the "Dispensing" panel of one drug. The pharmacy enters the quantity
 * it hands over, in the unit the price is per (Tablet, Strip, Pack, Sachet...), once the order is picked; the
 * line is that quantity x the price. The doctor's quantity is shown in the card's Prescription column.
 */
const DispenseQuantity: React.FC<DispenseQuantityProps> = ({
  line,
  editable,
  locked = false,
  declined,
  quantities,
  onQuantityChange,
  units,
  onUnitSaved,
}) => {
  const { t } = useTranslation();
  const [changingUnit, setChangingUnit] = useState(false);
  const [savingUnit, setSavingUnit] = useState(false);
  // the unit picked in the list; nothing is saved until the pharmacist presses Save (picking alone used to save,
  // so a slip of the mouse or an arrow key saved the wrong unit and the list closed under the pharmacist)
  const [chosenUnit, setChosenUnit] = useState('');
  const unitName = line.priceUnit?.display;
  const typed = quantities[line.order] ?? '';
  const quantity = parseQuantity(typed);
  const canSetUnit = Boolean(line.priceUnitService) && !line.billed;
  const prescribed =
    line.prescribedQuantity !== null && line.prescribedQuantity !== undefined
      ? `${Number(line.prescribedQuantity)} ${line.prescribedUnit ?? ''}`.trim()
      : t('notGiven', 'not given');
  // same unit as the prescription and more than prescribed: worth a second look
  const overPrescribed =
    quantity !== null &&
    unitName &&
    line.prescribedUnit === unitName &&
    line.prescribedQuantity &&
    quantity > Number(line.prescribedQuantity);

  const saveUnit = async (unitUuid: string) => {
    if (!unitUuid || !line.priceUnitService || savingUnit) {
      return;
    }
    setSavingUnit(true);
    try {
      await savePriceUnit(line.priceUnitService, unitUuid);
      setChangingUnit(false);
      setChosenUnit('');
      onUnitSaved();
    } catch (error) {
      showSnackbar({
        kind: 'error',
        title: t('couldNotSavePriceUnit', 'Could not save the price unit'),
        subtitle: error?.message,
      });
    } finally {
      setSavingUnit(false);
    }
  };

  const pickerValue = chosenUnit || line.priceUnit?.uuid || '';
  const canSave = Boolean(pickerValue) && pickerValue !== (line.priceUnit?.uuid ?? '');
  const unitPicker = (
    <div className={styles.unitPicker}>
      <Select
        id={`price-unit-${line.order}`}
        labelText={t('pricePer', 'Price per')}
        size="sm"
        value={pickerValue}
        disabled={savingUnit}
        data-testid="price-unit-select"
        onChange={(e) => setChosenUnit(e.target.value)}>
        <SelectItem value="" text={t('chooseUnit', 'Choose unit...')} disabled />
        {units.map((u) => (
          <SelectItem key={u.uuid} value={u.uuid} text={u.display} />
        ))}
      </Select>
      <div className={styles.unitActions}>
        {savingUnit ? (
          <InlineLoading description={t('saving', 'Saving...')} />
        ) : (
          <>
            <Button
              kind="primary"
              size="sm"
              disabled={!canSave}
              data-testid="save-price-unit"
              onClick={() => void saveUnit(pickerValue)}>
              {t('save', 'Save')}
            </Button>
            {changingUnit && (
              <Button
                kind="ghost"
                size="sm"
                onClick={() => {
                  setChangingUnit(false);
                  setChosenUnit('');
                }}>
                {t('cancel', 'Cancel')}
              </Button>
            )}
          </>
        )}
      </div>
    </div>
  );

  const priceRow = (
    <div className={styles.row}>
      <span className={styles.label}>{t('priceLabel', 'Price')}</span>
      <span className={styles.value} data-testid="unit-price">
        <strong>{formatNaira(line.unitPrice)}</strong>
        {unitName && !changingUnit && <span className={styles.per}> {t('perUnit', 'per {{unit}}', { unit: unitName })}</span>}
        {unitName && !changingUnit && canSetUnit && editable && !declined && (
          <Button kind="ghost" size="sm" className={styles.change} onClick={() => setChangingUnit(true)}>
            {t('change', 'Change')}
          </Button>
        )}
      </span>
    </div>
  );

  if (!line.priced) {
    return (
      <div className={styles.panel} data-testid="drug-price">
        <p className={styles.muted}>{t('noPriceInBilling', 'No price in billing')}</p>
      </div>
    );
  }

  if (line.billed) {
    return (
      <div className={styles.panel} data-testid="drug-price">
        {priceRow}
        <div className={styles.row}>
          <span className={styles.label}>{t('billedLabel', 'Billed')}</span>
          <span className={styles.value}>
            {line.billedQuantity ?? line.quantity} {unitName ?? ''} {'×'} {formatNaira(line.unitPrice)} ={' '}
            <strong>{formatNaira(line.total)}</strong>
          </span>
        </div>
        <Tag type="green">{t('billedOn', 'Billed ({{receipt}})', { receipt: line.billed })}</Tag>
      </div>
    );
  }

  return (
    <div className={styles.panel} data-testid="drug-price">
      {priceRow}
      {declined && <p className={styles.muted}>{t('notCharged', '(declined, not charged)')}</p>}
      {locked && !declined && (
        <p className={styles.pickFirst} data-testid="pick-first">
          {t('pickFirst', 'Pick the order first, then enter the quantity dispensed here.')}
        </p>
      )}
      {editable && !declined && (!unitName || changingUnit) && canSetUnit && unitPicker}
      {editable && !declined && !unitName && !canSetUnit && (
        <p className={styles.warning}>
          {t('noPriceUnit', 'What the price is per is not set for this drug; check the quantity carefully.')}
        </p>
      )}
      {editable && !declined && (
        <div className={styles.entry}>
          <NumberInput
            id={`dispense-quantity-${line.order}`}
            data-testid="dispense-quantity"
            label={
              unitName
                ? t('dispenseQuantityIn', 'Quantity dispensed ({{unit}})', { unit: unitName })
                : t('dispenseQuantity', 'Quantity dispensed')
            }
            min={1}
            max={9999}
            step={1}
            allowEmpty
            hideSteppers
            value={typed}
            invalid={typed !== '' && quantity === null}
            invalidText={t('wholeNumber', 'A whole number from 1 to 9999')}
            disabled={!unitName && canSetUnit}
            helperText={
              !unitName && canSetUnit ? t('chooseUnitFirst', 'Choose what the price is per first') : undefined
            }
            onChange={(e, { value }) =>
              onQuantityChange(line.order, String(value ?? (e?.target as HTMLInputElement)?.value ?? ''))
            }
          />
          <span className={styles.sum} data-testid="line-total">
            {quantity !== null ? `${quantity} ${unitName ?? ''} × ${formatNaira(line.unitPrice)} ` : ''}={' '}
            <strong>{formatNaira(lineTotal(line, quantities))}</strong>
          </span>
        </div>
      )}
      {overPrescribed && (
        <p className={styles.warning} data-testid="over-prescribed">
          {t('moreThanPrescribed', 'More than prescribed ({{prescribed}}).', { prescribed })}
        </p>
      )}
    </div>
  );
};

export default DispenseQuantity;
