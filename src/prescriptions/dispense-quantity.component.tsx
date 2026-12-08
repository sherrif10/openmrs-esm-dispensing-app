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
  /** the pharmacy can still enter the quantity (priced, not billed, not declined, not finished) */
  editable: boolean;
  declined: boolean;
  quantities: DispenseQuantities;
  onQuantityChange: (orderUuid: string, value: string) => void;
  units: Array<PriceUnit>;
  /** after the price unit was saved: reload the prices */
  onUnitSaved: () => void;
}

/**
 * MediHealth (8 Dec 2026): one drug of the prescription on the Dispensing screen. The doctor's quantity is
 * only shown for reference; the pharmacy enters the quantity it hands over, in the unit the price is per
 * (Tablet, Strip, Pack, Sachet...), and the line total is that quantity x the price.
 */
const DispenseQuantity: React.FC<DispenseQuantityProps> = ({
  line,
  editable,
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

  if (!line.priced) {
    return (
      <p className={styles.line} data-testid="drug-price">
        <span className={styles.reference}>
          {t('prescribedQuantity', 'Prescribed')}: {prescribed}
        </span>{' '}
        {t('noPriceInBilling', 'No price in billing')}
      </p>
    );
  }

  if (line.billed) {
    return (
      <p className={styles.line} data-testid="drug-price">
        <span className={styles.reference}>
          {t('prescribedQuantity', 'Prescribed')}: {prescribed}
        </span>
        <span>
          {line.billedQuantity ?? line.quantity} {unitName ?? ''} {'×'} {formatNaira(line.unitPrice)} ={' '}
          <strong>{formatNaira(line.total)}</strong>
        </span>
        <Tag type="green">{t('billedOn', 'Billed ({{receipt}})', { receipt: line.billed })}</Tag>
      </p>
    );
  }

  return (
    <div className={styles.block} data-testid="drug-price">
      <p className={styles.line}>
        <span className={styles.reference} data-testid="prescribed-quantity">
          {t('prescribedQuantity', 'Prescribed')}: {prescribed}
        </span>
        <span data-testid="unit-price">
          {t('priceLabel', 'Price')}: <strong>{formatNaira(line.unitPrice)}</strong>{' '}
          {unitName && !changingUnit && (
            <>
              {t('perUnit', 'per {{unit}}', { unit: unitName })}
              {canSetUnit && editable && (
                <Button kind="ghost" size="sm" className={styles.change} onClick={() => setChangingUnit(true)}>
                  {t('change', 'Change')}
                </Button>
              )}
            </>
          )}
        </span>
        {declined && <span> {t('notCharged', '(declined, not charged)')}</span>}
      </p>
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
            size="sm"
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
          <span className={styles.total} data-testid="line-total">
            = <strong>{formatNaira(lineTotal(line, quantities))}</strong>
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
