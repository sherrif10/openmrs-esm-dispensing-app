import React, { useEffect, useState } from 'react';
import { Checkbox, SkeletonText, Tag, Tile } from '@carbon/react';
import { WarningFilled } from '@carbon/react/icons';
import { useTranslation } from 'react-i18next';
import { type PatientUuid, useConfig, UserHasAccess } from '@openmrs/esm-framework';
import {
  computeMedicationRequestCombinedStatus,
  getConceptCodingDisplay,
  useStaleEncounterUuids,
  getMostRecentMedicationDispenseStatus,
  isBundleDeclined,
  isBundleDispensable,
  isBundlePickable,
} from '../utils';
import {
  type DispenseQuantities,
  formatNaira,
  lineTotal,
  usePharmacyBill,
  usePriceUnits,
} from '../medication-request/pharmacy-bill.resource';
import DispenseQuantity from './dispense-quantity.component';
import DrugDispenseCard from './drug-dispense-card.component';
import BulkActions from './bulk-actions.component';
import Pay1PaymentStatus from './pay1-payment-status.component';
import { PRIVILEGE_CREATE_DISPENSE } from '../constants';
import {
  type AllergyIntolerance,
  type MedicationRequestBundle,
  MedicationRequestCombinedStatus,
  MedicationDispenseStatus,
} from '../types';
import { type PharmacyConfig } from '../config-schema';
import { usePatientAllergies, usePrescriptionDetails } from '../medication-request/medication-request.resource';
import ActionButtons from '../components/action-buttons.component';
import MedicationEvent from '../components/medication-event.component';
import PrescriptionsActionsFooter from './prescription-actions.component';
import styles from './prescription-details.scss';

// MediHealth: quantities typed on the Dispensing screen, kept while the pharmacist moves between tabs (Ordered ->
// Picked re-opens the prescription, which used to start empty again). Dropped once the drug is billed.
const typedQuantities: DispenseQuantities = {};

const PrescriptionDetails: React.FC<{
  encounterUuid: string;
  patientUuid: PatientUuid;
}> = ({ encounterUuid, patientUuid }) => {
  const { t } = useTranslation();
  const config = useConfig<PharmacyConfig>();
  const {
    allergies,
    totalAllergies,
    isLoading: isLoadingAllergies,
    error: allergiesError,
  } = usePatientAllergies(patientUuid, config.refreshInterval);
  const { medicationRequestBundles, error, isLoading } = usePrescriptionDetails(encounterUuid, config.refreshInterval);
  const { staleEncounterUuids } = useStaleEncounterUuids();
  const bulk = config.dispenseBehavior.bulkPickAndDispense;
  const {
    linesByOrder,
    payBeforeDispense,
    bills,
    requireQuantity,
    error: pricesError,
    mutate: reloadPrices,
  } = usePharmacyBill(bulk ? encounterUuid : null);
  const pricesAvailable = bulk && !pricesError;
  // MediHealth Pay1: the receipts this prescription was billed on (one Pay1 status per bill)
  const billedReceipts = Array.from(
    new Set(
      Object.values(linesByOrder)
        .map((line) => line.billed)
        .filter((receipt): receipt is string => !!receipt),
    ),
  );
  // "Picked from store" ticks: only to help the pharmacist keep track while collecting the drugs
  const [pickedFromStore, setPickedFromStore] = useState<Record<string, boolean>>({});
  // MediHealth: the quantity the pharmacy hands over, per drug, in the price unit (the bill uses it)
  const [quantities, setQuantities] = useState<DispenseQuantities>(() => ({ ...typedQuantities }));
  const units = usePriceUnits();
  useEffect(() => {
    // start from the prescribed quantity only when it is already in the price unit
    setQuantities((current) => {
      const next = { ...current };
      let changed = false;
      Object.values(linesByOrder).forEach((line) => {
        if (line.billed) {
          delete typedQuantities[line.order];
        }
        if (next[line.order] === undefined && !line.billed && line.suggestedQuantity) {
          next[line.order] = String(line.suggestedQuantity);
          changed = true;
        }
      });
      return changed ? next : current;
    });
  }, [linesByOrder]);

  const priceLine = (bundle: MedicationRequestBundle): React.ReactNode => {
    const line = linesByOrder[bundle.request.id];
    if (!pricesAvailable || !line) {
      return null;
    }
    const days = config.medicationRequestExpirationPeriodInDays;
    // the quantity is entered once the order is picked (on the Ordered tab everything stays locked)
    const picked = isBundleDispensable(bundle, days);
    return (
      <DispenseQuantity
        line={line}
        editable={picked && line.priced && !line.billed}
        locked={isBundlePickable(bundle, days)}
        declined={isBundleDeclined(bundle)}
        quantities={quantities}
        onQuantityChange={(order, value) => {
          typedQuantities[order] = value;
          setQuantities((current) => ({ ...current, [order]: value }));
        }}
        units={units}
        onUnitSaved={() => void reloadPrices()}
      />
    );
  };

  const generateStatusTag = (medicationRequestBundle: MedicationRequestBundle): React.ReactNode => {
    const combinedStatus: MedicationRequestCombinedStatus = computeMedicationRequestCombinedStatus(
      medicationRequestBundle.request,
      config.medicationRequestExpirationPeriodInDays,
    );

    if (combinedStatus === MedicationRequestCombinedStatus.cancelled) {
      return <Tag type="red">{t('cancelled', 'Cancelled')}</Tag>;
    }

    if (combinedStatus === MedicationRequestCombinedStatus.completed) {
      return <Tag type="green">{t('completed', 'Completed')}</Tag>;
    }

    if (combinedStatus === MedicationRequestCombinedStatus.expired) {
      return <Tag type="red">{t('expired', 'Expired')}</Tag>;
    }

    if (combinedStatus === MedicationRequestCombinedStatus.declined) {
      return <Tag type="red">{t('closed', 'Closed')}</Tag>;
    }

    if (combinedStatus === MedicationRequestCombinedStatus.on_hold) {
      return <Tag type="red">{t('paused', 'Paused')}</Tag>;
    }

    // If there is no combined status, but the last event was a dispense, display "dispensed"
    const mostRecentDispenseStatus = getMostRecentMedicationDispenseStatus(medicationRequestBundle.dispenses);
    if (mostRecentDispenseStatus === MedicationDispenseStatus.completed) {
      return <Tag type="gray">{t('dispensed', 'Dispensed')}</Tag>;
    }

    return null;
  };

  const displayAllergies = (allergies: Array<AllergyIntolerance>): string => {
    const fallbackLabel = t('unknownAllergy', 'Unknown allergy');
    return allergies
      .map((allergy) => {
        // Prefer code.text as it contains the human-readable allergen name
        // (especially important for "Other" type allergies where coding display is generic)
        if (allergy.code?.text) {
          return allergy.code.text;
        }
        if (allergy.code?.coding?.length) {
          return getConceptCodingDisplay(allergy.code.coding) ?? allergy.code.coding[0]?.display;
        }
        return fallbackLabel;
      })
      .filter(Boolean)
      .join(', ');
  };

  return (
    <div className={styles.prescriptionContainer}>
      {pricesAvailable && billedReceipts.map((receipt) => <Pay1PaymentStatus key={receipt} receiptNumber={receipt} />)}
      {isLoadingAllergies && (
        <Tile className={styles.skeletonTile}>
          <SkeletonText />
        </Tile>
      )}
      {!isLoadingAllergies && (
        <Tile className={styles.allergiesTile}>
          <div className={styles.allergiesContent}>
            <div>
              <WarningFilled size={24} className={styles.allergiesIcon} />
              <p>
                {allergiesError && (
                  <span className={styles.error}>
                    {t('errorLoadingAllergies', 'Error loading allergies')}: {allergiesError.message}
                  </span>
                )}
                {!allergiesError && totalAllergies > 0 && (
                  <span>
                    <span className={styles.allergiesCount}>
                      {t('allergiesCount', '{{ count }} allergies', {
                        count: totalAllergies,
                      })}
                    </span>{' '}
                    {displayAllergies(allergies)}
                  </span>
                )}
                {!allergiesError &&
                  typeof totalAllergies === 'number' &&
                  totalAllergies === 0 &&
                  t('noAllergyDetailsFound', 'No allergy details found')}
              </p>
            </div>
          </div>
        </Tile>
      )}
      <h5 className={styles.prescribedHeader}>{t('prescribed', 'Prescribed')}</h5>
      {isLoading && (
        <Tile className={styles.skeletonTile}>
          <SkeletonText paragraph lineCount={2} />
        </Tile>
      )}
      {error && (
        <p className={styles.error}>
          {t('errorLoadingPrescriptionDetails', 'Error loading prescription details')}: {error.message}
        </p>
      )}
      {medicationRequestBundles &&
        (medicationRequestBundles.length > 0 ? (
          medicationRequestBundles.map((bundle) =>
            bulk ? (
              <DrugDispenseCard
                key={bundle.request.id}
                request={bundle.request}
                status={generateStatusTag(bundle)}
                declined={isBundleDeclined(bundle)}
                total={
                  pricesAvailable && linesByOrder[bundle.request.id]?.priced
                    ? formatNaira(lineTotal(linesByOrder[bundle.request.id], quantities))
                    : null
                }
                dispensing={priceLine(bundle)}
                footerStart={
                  isBundleDispensable(bundle, config.medicationRequestExpirationPeriodInDays) && (
                    <Checkbox
                      id={`picked-from-store-${bundle.request.id}`}
                      labelText={t('pickedFromStore', 'Picked from store')}
                      checked={Boolean(pickedFromStore[bundle.request.id])}
                      onChange={(_, { checked }) =>
                        setPickedFromStore((current) => ({ ...current, [bundle.request.id]: checked }))
                      }
                    />
                  )
                }
                footerEnd={
                  <UserHasAccess privilege={PRIVILEGE_CREATE_DISPENSE}>
                    <ActionButtons
                      patientUuid={patientUuid}
                      encounterUuid={encounterUuid}
                      medicationRequestBundle={bundle}
                      disabled={staleEncounterUuids.includes(encounterUuid)}
                    />
                  </UserHasAccess>
                }
              />
            ) : (
            <MedicationEvent
              key={bundle.request.id}
              medicationEvent={bundle.request}
              status={generateStatusTag(bundle)}>
              {priceLine(bundle)}
              {bulk && isBundleDispensable(bundle, config.medicationRequestExpirationPeriodInDays) && (
                <Checkbox
                  id={`picked-from-store-${bundle.request.id}`}
                  labelText={t('pickedFromStore', 'Picked from store')}
                  checked={Boolean(pickedFromStore[bundle.request.id])}
                  onChange={(_, { checked }) =>
                    setPickedFromStore((current) => ({ ...current, [bundle.request.id]: checked }))
                  }
                />
              )}
              <UserHasAccess privilege={PRIVILEGE_CREATE_DISPENSE}>
                <ActionButtons
                  patientUuid={patientUuid}
                  encounterUuid={encounterUuid}
                  medicationRequestBundle={bundle}
                  disabled={staleEncounterUuids.includes(encounterUuid)}
                />
              </UserHasAccess>
            </MedicationEvent>
            ),
          )
        ) : (
          <p className={styles.emptyState}>{t('noPrescriptionsFound', 'No prescriptions found')}</p>
        ))}
      {bulk && medicationRequestBundles?.length > 0 && (
        <UserHasAccess privilege={PRIVILEGE_CREATE_DISPENSE}>
          <BulkActions
            encounterUuid={encounterUuid}
            bundles={medicationRequestBundles}
            linesByOrder={linesByOrder}
            payBeforeDispense={pricesAvailable && payBeforeDispense}
            bills={bills}
            quantities={quantities}
            requireQuantity={requireQuantity}
            pricesAvailable={pricesAvailable}
            onBillChanged={() => void reloadPrices()}
            disabled={staleEncounterUuids.includes(encounterUuid)}
          />
        </UserHasAccess>
      )}
      {medicationRequestBundles?.length > 0 && (
        <PrescriptionsActionsFooter
          encounterUuid={encounterUuid}
          patientUuid={patientUuid}
          medicationRequestBundles={medicationRequestBundles}
        />
      )}
    </div>
  );
};

export default PrescriptionDetails;
