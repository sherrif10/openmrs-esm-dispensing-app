import useSWR from 'swr';
import {
  type FetchResponse,
  type Location,
  openmrsFetch,
  restBaseUrl,
  useFeatureFlag,
  useSession,
} from '@openmrs/esm-framework';
import { type SimpleLocation } from '../types';
import { type PharmacyConfig } from '../config-schema';
import { useMemo } from 'react';

export class MissingOptionalBackendDependencyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MissingOptionalBackendDependencyError';
  }
}

/**
 * Returns the list of locations to show in the location filter dropdown, based on the configuration. If the
 * restrictToVisitLocationDescendants option is enabled, only returns locations that are descendants of the current login
 * location's nearest ancestor tagged as a visit location.
 * Location options are further filtered with the tag specified in the configuration.
 */
export function useLocations(config: PharmacyConfig) {
  const { restrictToVisitLocationDescendants } = config.locationBehavior;
  const byTag = useLocationsByTag(config, !restrictToVisitLocationDescendants);
  const byVisit = useVisitLocationDescendants(config, restrictToVisitLocationDescendants);
  return restrictToVisitLocationDescendants ? byVisit : byTag;
}

function toSimpleLocation(associatedPharmacyLocationAttribute: string) {
  return (e: Location): SimpleLocation => ({
    id: e.uuid,
    name: e.name,
    associatedPharmacyLocation:
      e.attributes?.find((a) => a.attributeType.name === associatedPharmacyLocationAttribute)?.value?.uuid ?? null,
  });
}

function useLocationsByTag(config: PharmacyConfig, enabled: boolean) {
  const { tag, associatedPharmacyLocationAttribute } = config.locationBehavior.locationFilter;
  const url = enabled
    ? `${restBaseUrl}/location?tag=${encodeURIComponent(tag)}&v=custom:(uuid,name,attributes:(attributeType:(name),value:(uuid)))`
    : null;
  const { data, ...rest } = useSWR<FetchResponse<{ results: Location[] }>>(url, openmrsFetch);

  const locations = useMemo(
    () =>
      (data?.data?.results ?? [])
        .map(toSimpleLocation(associatedPharmacyLocationAttribute))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [data, associatedPharmacyLocationAttribute],
  );

  return { locations, ...rest };
}

function useVisitLocationDescendants(config: PharmacyConfig, enabled: boolean) {
  const { sessionLocation } = useSession();
  const { tag, associatedPharmacyLocationAttribute } = config.locationBehavior.locationFilter;
  const isEMRAPIInstalled = useFeatureFlag('emrapi-module');

  const configError = useMemo(
    () =>
      enabled && !isEMRAPIInstalled
        ? new MissingOptionalBackendDependencyError(
            'The restrictToVisitLocationDescendants option is enabled in the configuration, but the EMR API module is not installed.',
          )
        : null,
    [enabled, isEMRAPIInstalled],
  );

  const url =
    enabled && !configError && sessionLocation?.uuid
      ? `${restBaseUrl}/emrapi/locationThatSupportsVisits?location=${sessionLocation.uuid}&v=custom:(uuid,name,descendantLocations:(uuid,name,tags,attributes:(attributeType:(name),value:(uuid))))`
      : null;
  const { data, ...rest } = useSWR<FetchResponse<{ descendantLocations: Location[] }>>(url, openmrsFetch);

  const locations = useMemo(
    () =>
      (data?.data?.descendantLocations ?? [])
        // emrapi/locationThatSupportsVisits does not support server-side tag filtering, so we filter client-side
        .filter((l) => l.tags?.some((t) => t.display === tag))
        .map(toSimpleLocation(associatedPharmacyLocationAttribute))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [data, tag, associatedPharmacyLocationAttribute],
  );

  return { locations, ...rest, error: configError ?? rest.error };
}

/**
 * MediHealth: true when this location is the pharmacy of the given login location, either through the
 * "associated pharmacy location" attribute or because the login location IS the location (a PHC whose
 * staff log in at the PHC itself and whose orders are placed at the PHC).
 */
export function isSessionPharmacyLocation(location: SimpleLocation, sessionLocationUuid?: string) {
  return (
    !!sessionLocationUuid &&
    (location.associatedPharmacyLocation === sessionLocationUuid || location.id === sessionLocationUuid)
  );
}

/**
 * MediHealth: every PHC must see only its own prescriptions. When the login location is one of the filter
 * locations, users other than superusers are locked to it: the lists, counts and patient search only
 * offer that location. Superusers, and logins elsewhere, keep the full list.
 */
export function usePharmacyScope(locations: SimpleLocation[]) {
  const { sessionLocation, user } = useSession();
  return useMemo(() => {
    const sessionLocations = (locations ?? []).filter((l) => isSessionPharmacyLocation(l, sessionLocation?.uuid));
    const isSuperUser = !!user?.roles?.some((role) => role.display === 'System Developer');
    const locked = sessionLocations.length > 0 && !isSuperUser;
    // what the lists start on: the locked PHC, otherwise upstream's rule (the associated pharmacy location only)
    const defaultLocations = locked
      ? sessionLocations
      : (locations ?? []).filter(
          (l) => !!sessionLocation?.uuid && l.associatedPharmacyLocation === sessionLocation.uuid,
        );
    return { sessionLocations, locked, defaultLocations, scopedLocations: locked ? sessionLocations : locations };
  }, [locations, sessionLocation?.uuid, user]);
}
