import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MultiSelect, Search, TabPanel } from '@carbon/react';
import { useConfig, useDebounce, useSession } from '@openmrs/esm-framework';
import { type PharmacyConfig } from '../config-schema';
import PrescriptionsTable from './prescriptions-table.component';
import styles from './prescriptions.scss';
import { type PrescriptionStage, type SimpleLocation } from '../types';

interface PrescriptionTabPanelProps {
  isTabActive: boolean;
  status?: string;
  stage?: PrescriptionStage;
  customPrescriptionsTableEndpoint?: string;
  locations: SimpleLocation[];
  isLocationsLoading: boolean;
  /** MediHealth: the user is locked to `locations` (their own PHC), so start on all of them */
  lockedToLocations?: boolean;
  /** MediHealth: a search set from outside (the Pay1 bell); a new nonce applies it again */
  externalSearch?: { term: string; nonce: number } | null;
}

const PrescriptionTabPanel: React.FC<PrescriptionTabPanelProps> = ({
  status,
  stage,
  isTabActive,
  customPrescriptionsTableEndpoint,
  locations,
  isLocationsLoading,
  lockedToLocations = false,
  externalSearch = null,
}) => {
  const { t } = useTranslation();
  const config = useConfig<PharmacyConfig>();
  const isInitialized = useRef(false);
  const { sessionLocation } = useSession();
  const [searchTerm, setSearchTerm] = useState('');
  const debouncedSearchTerm = useDebounce(searchTerm, 500);
  const [filterLocations, setFilterLocations] = useState<SimpleLocation[]>([]);
  const [expandSingle, setExpandSingle] = useState(false);
  useEffect(() => {
    if (externalSearch?.term) {
      setSearchTerm(externalSearch.term);
      setExpandSingle(true);
    }
  }, [externalSearch?.term, externalSearch?.nonce]);

  // set any initially selected locations
  useEffect(() => {
    if (!isInitialized.current && !isLocationsLoading && sessionLocation?.uuid) {
      setFilterLocations(
        (lockedToLocations
          ? locations
          : locations?.filter((l) => {
              return sessionLocation?.uuid === l.associatedPharmacyLocation;
            })) || [],
      );
      isInitialized.current = true; // we only want to run when the component is first mounted so we don't override user changes
    }
  }, [isLocationsLoading, sessionLocation, locations, lockedToLocations]);

  return (
    <TabPanel>
      <div className={styles.searchContainer}>
        {config.locationBehavior?.locationFilter?.enabled &&
          !isLocationsLoading &&
          isInitialized.current &&
          locations?.length > 1 && (
            <MultiSelect
              hideLabel
              id="locationFilter"
              label={t('filterByLocations', 'Filter by locations')}
              initialSelectedItems={filterLocations}
              items={locations}
              itemToString={(item: SimpleLocation) => item?.name}
              onChange={({ selectedItems }) => {
                setFilterLocations(selectedItems);
              }}
              className={styles.locationFilter}
            />
          )}
        <Search
          closeButtonLabelText={t('clearSearchInput', 'Clear search input')}
          value={searchTerm}
          placeholder={t('searchByPatientIdOrName', 'Search by patient ID or name')}
          labelText={t('searchByPatientIdOrName', 'Search by patient ID or name')}
          onChange={(e) => {
            e.preventDefault();
            setSearchTerm(e.target.value);
            setExpandSingle(false);
          }}
          size="md"
          className={styles.patientSearch}
        />
      </div>
      <PrescriptionsTable
        // wait for the initial location so a PHC never sees other PHCs' prescriptions, even briefly
        loadData={isTabActive && isInitialized.current}
        status={status}
        stage={stage}
        customPrescriptionsTableEndpoint={customPrescriptionsTableEndpoint}
        debouncedSearchTerm={debouncedSearchTerm}
        expandSingleRow={expandSingle && debouncedSearchTerm === searchTerm}
        locations={
          config.locationBehavior.restrictToVisitLocationDescendants && filterLocations.length === 0
            ? locations
            : filterLocations
        }
      />
    </TabPanel>
  );
};

export default PrescriptionTabPanel;
