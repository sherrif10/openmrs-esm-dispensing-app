import { defineConfigSchema, getAsyncLifecycle, getSyncLifecycle } from '@openmrs/esm-framework';
import { configSchema } from './config-schema';
import CloseActionButton from './components/prescription-actions/close-action-button.component';
import DispenseActionButton from './components/prescription-actions/dispense-action-button.component';
import DispensingComponent from './dispensing.component';
import DispensingDashboardComponent from './dashboard/dispensing-dashboard.component';
import DispensingLinkComponent from './dispensing-link.component';
import DispensingLinkHomepageComponent from './dashboard/dispensing-dashboard-link.component';
import PauseActionButton from './components/prescription-actions/pause-action-button.component';
import PickActionButton from './components/prescription-actions/pick-action-button.component';

export const importTranslation = require.context('../translations', false, /.json$/, 'lazy');

const moduleName = '@openmrs/esm-dispensing-app';

const options = {
  featureName: 'dispensing',
  moduleName,
};

export function startupApp() {
  defineConfigSchema(moduleName, configSchema);
}

export const dispensing = getSyncLifecycle(DispensingComponent, options);

export const dispensingLink = getSyncLifecycle(DispensingLinkComponent, options);

export const dispensingDashboard = getSyncLifecycle(DispensingDashboardComponent, options);

export const dispensingDashboardLink = getSyncLifecycle(DispensingLinkHomepageComponent, options);

// Prescription action buttons
export const closeActionButton = getSyncLifecycle(CloseActionButton, options);
export const dispenseActionButton = getSyncLifecycle(DispenseActionButton, options);
export const pauseActionButton = getSyncLifecycle(PauseActionButton, options);
export const pickActionButton = getSyncLifecycle(PickActionButton, options);

// Prescription actions footer
export const prescriptionPrintAction = getAsyncLifecycle(
  () => import('./print-prescription/prescription-print-action.extension'),
  options,
);

// Dispensing workspace
// t('closePrescription', 'Close prescription')
export const closeDispenseWorkspace = getAsyncLifecycle(() => import('./forms/close-dispense-form.workspace'), options);
// t('dispensePrescription', 'Dispense prescription')
export const dispenseWorkspace = getAsyncLifecycle(() => import('./forms/dispense-form.workspace'), options);
// t('pausePrescription', 'Pause prescription')
export const pauseDispenseWorkspace = getAsyncLifecycle(() => import('./forms/pause-dispense-form.workspace'), options);

export const printPrescriptionPreviewModal = getAsyncLifecycle(
  () => import('./print-prescription/prescription-print-preview.modal'),
  options,
);
export const deleteConfirmModal = getAsyncLifecycle(() => import('./history/delete-confirm.modal'), options);
export const duplicateDispenseModal = getAsyncLifecycle(() => import('./forms/duplicate-dispense.modal'), options);

// MediHealth Pay1 (terminal flow): Pay1 status tag on Laboratory > Tests ordered, and the bill card dialog
export const pay1LabPaymentStatus = getAsyncLifecycle(() => import('./pay1/pay1-lab-status.component'), options);
export const pay1BillModal = getAsyncLifecycle(() => import('./pay1/pay1-bill.modal'), options);
export const pay1VisitFee = getAsyncLifecycle(() => import('./pay1/pay1-visit-fee.component'), options);
// MediHealth (20 Dec 2026): chime + note when a new bill is made at the user's PHC (top bar bell)
export const billAlert = getAsyncLifecycle(() => import('./pay1/bill-alert.component'), options);
// MediHealth (21 Dec 2026): System Administration > New bill sound (the system admin uploads the sound)
export const billSoundSettings = getAsyncLifecycle(() => import('./pay1/bill-sound-settings.component'), options);
export const billSoundAdminCard = getAsyncLifecycle(() => import('./pay1/bill-sound-admin-card.component'), options);

export const patientDiagnoses = getAsyncLifecycle(() => import('./diagnoses/diagnoses.component'), options);
export const patientConditions = getAsyncLifecycle(() => import('./conditions/conditions.component'), options);

export const onPrescriptionFilledModal = getAsyncLifecycle(
  () => import('./fill-prescription/on-prescription-filled.modal'),
  options,
);
