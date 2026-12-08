import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import DrugDispenseCard from './drug-dispense-card.component';
import { type MedicationRequest } from '../types';

const request = {
  resourceType: 'MedicationRequest',
  id: 'o1',
  medicationReference: { reference: 'Medication/m1', display: 'AMLODIPINE 10MG(28s)' },
  dosageInstruction: [
    {
      doseAndRate: [{ doseQuantity: { value: 1, unit: 'Tablet' } }],
      route: { text: 'Oral' },
      timing: { code: { text: 'Once daily' }, repeat: { duration: 30, durationUnit: 'Days' } },
    },
  ],
  dispenseRequest: { quantity: { value: 30, unit: 'Tablet' }, numberOfRepeatsAllowed: 0 },
} as unknown as MedicationRequest;

describe('DrugDispenseCard', () => {
  it('shows the drug, the prescription, the dispensing panel and the line total', () => {
    render(
      <DrugDispenseCard
        request={request}
        total="₦1,000.00"
        dispensing={<span>dispensing panel</span>}
        footerEnd={<button>Decline</button>}
      />,
    );
    expect(screen.getByRole('heading', { name: 'AMLODIPINE 10MG(28s)' })).toBeInTheDocument();
    const facts = screen.getByTestId('prescribed-quantity-facts');
    expect(facts).toHaveTextContent('Dose1 Tablet');
    expect(facts).toHaveTextContent('RouteOral');
    expect(facts).toHaveTextContent('FrequencyOnce daily');
    expect(facts).toHaveTextContent('Duration30 Days');
    expect(facts).toHaveTextContent('Prescribed30 Tablet');
    expect(screen.getByTestId('card-total')).toHaveTextContent('₦1,000.00');
    expect(screen.getByText('dispensing panel')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Decline' })).toBeInTheDocument();
  });

  it('says "not given" when the doctor left the quantity out', () => {
    const noQty = { ...request, dispenseRequest: { numberOfRepeatsAllowed: 0 } } as unknown as MedicationRequest;
    render(<DrugDispenseCard request={noQty} />);
    expect(screen.getByTestId('prescribed-quantity-facts')).toHaveTextContent('Prescribednot given');
  });
});
