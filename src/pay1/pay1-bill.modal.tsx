import React from 'react';
import { Button, InlineLoading, ModalBody, ModalFooter, ModalHeader } from '@carbon/react';
import { useTranslation } from 'react-i18next';
import { getCoreTranslation } from '@openmrs/esm-framework';
import { usePay1Status } from '../medication-request/pay1-status.resource';
import Pay1BillCard from './pay1-bill-card.component';

/** MediHealth Pay1: the bill card in a dialog (Laboratory tests list). */
const Pay1BillModal: React.FC<{
  bill: string;
  /** the test whose tag was clicked (marked on the bill's list of tests) */
  order?: string;
  context?: 'pharmacy' | 'lab' | 'records';
  closeModal: () => void;
}> = ({ bill, order, context = 'lab', closeModal }) => {
  const { t } = useTranslation();
  const { status, isLoading, mutate } = usePay1Status(bill);
  return (
    <>
      <ModalHeader closeModal={closeModal} title={t('pay1Payment', 'Pay1 payment')} />
      <ModalBody>
        {isLoading && <InlineLoading description={t('loading', 'Loading...')} />}
        {!isLoading && status && (
          <Pay1BillCard status={status} context={context} order={order} onChanged={() => mutate()} />
        )}
        {!isLoading && !status && <p>{t('pay1NoBill', 'No Pay1 bill found.')}</p>}
      </ModalBody>
      <ModalFooter>
        <Button kind="secondary" onClick={closeModal}>
          {getCoreTranslation('close', 'Close')}
        </Button>
      </ModalFooter>
    </>
  );
};

export default Pay1BillModal;
