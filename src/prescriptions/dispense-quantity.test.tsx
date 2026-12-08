import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { openmrsFetch } from '@openmrs/esm-framework';
import DispenseQuantity from './dispense-quantity.component';
import { type PharmacyBillLine } from '../medication-request/pharmacy-bill.resource';

// the shared mock ignores {{placeholders}}; these labels carry the unit, so fill them in
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, fallback?: string, options?: Record<string, unknown>) =>
      (fallback ?? key).replace(/\{\{\s*(\w+)\s*\}\}/g, (_, name) => String(options?.[name] ?? '')),
  }),
}));

const PACK = { uuid: 'pack-uuid', display: 'Pack' };
const TABLET = { uuid: 'tab-uuid', display: 'Tablet' };
const base: PharmacyBillLine = {
  order: 'o1',
  drug: 'AMLODIPINE 10MG(28s)',
  quantity: 30,
  unitPrice: 1000,
  total: null,
  priced: true,
  billed: null,
  prescribedQuantity: 30,
  prescribedUnit: 'Tablet',
  priceUnit: PACK,
  priceUnitService: 'svc-1',
  suggestedQuantity: null,
};

const renderLine = (
  line: PharmacyBillLine,
  quantities = {},
  onQuantityChange = vi.fn(),
  onUnitSaved = vi.fn(),
  { editable = true, locked = false } = {},
) =>
  render(
    <DispenseQuantity
      line={line}
      editable={editable}
      locked={locked}
      declined={false}
      quantities={quantities}
      onQuantityChange={onQuantityChange}
      units={[TABLET, PACK]}
      onUnitSaved={onUnitSaved}
    />,
  );

describe('DispenseQuantity', () => {
  it('prices the quantity the pharmacy enters', () => {
    renderLine(base, { o1: '1' });
    expect(screen.getByTestId('unit-price')).toHaveTextContent(/1,000\.00.*per Pack/);
    expect(screen.getByLabelText('Quantity dispensed (Pack)')).toHaveValue(1);
    // 1 pack, not 30 tablets x the pack price
    expect(screen.getByTestId('line-total')).toHaveTextContent(/1 Pack × ₦1,000\.00 = ₦1,000\.00/);
  });

  it('before Pick Order nothing can be entered', () => {
    renderLine({ ...base, priceUnit: null }, {}, vi.fn(), vi.fn(), { editable: false, locked: true });
    expect(screen.getByTestId('pick-first')).toHaveTextContent('Pick the order first');
    expect(screen.queryByTestId('dispense-quantity')).not.toBeInTheDocument();
    expect(screen.queryByTestId('price-unit-select')).not.toBeInTheDocument();
  });

  it('passes what the pharmacist types', async () => {
    const onQuantityChange = vi.fn();
    renderLine(base, {}, onQuantityChange);
    expect(screen.getByTestId('line-total')).toHaveTextContent(/₦0\.00/);
    await userEvent.type(screen.getByLabelText('Quantity dispensed (Pack)'), '2');
    expect(onQuantityChange).toHaveBeenLastCalledWith('o1', '2');
  });

  it('warns when more than prescribed in the same unit', () => {
    renderLine({ ...base, priceUnit: TABLET }, { o1: '40' });
    expect(screen.getByTestId('over-prescribed')).toHaveTextContent('More than prescribed (30 Tablet).');
  });

  it('asks what the price is per before the quantity, and saves it only on Save', async () => {
    const onUnitSaved = vi.fn();
    vi.mocked(openmrsFetch).mockResolvedValue({ data: {} } as never);
    renderLine({ ...base, priceUnit: null }, {}, vi.fn(), onUnitSaved);
    expect(screen.getByLabelText('Quantity dispensed')).toBeDisabled();
    expect(screen.getByTestId('save-price-unit')).toBeDisabled();
    // picking (or arrowing through) the list saves nothing and keeps the list on screen
    await userEvent.selectOptions(screen.getByTestId('price-unit-select'), 'tab-uuid');
    await userEvent.selectOptions(screen.getByTestId('price-unit-select'), 'pack-uuid');
    expect(openmrsFetch).not.toHaveBeenCalled();
    expect(screen.getByTestId('price-unit-select')).toHaveValue('pack-uuid');
    await userEvent.click(screen.getByTestId('save-price-unit'));
    expect(openmrsFetch).toHaveBeenCalledTimes(1);
    expect(openmrsFetch).toHaveBeenCalledWith(
      expect.stringContaining('/billing/api/price-units'),
      expect.objectContaining({ method: 'POST', body: { service: 'svc-1', unit: 'pack-uuid' } }),
    );
    expect(onUnitSaved).toHaveBeenCalled();
  });

  it('a billed drug shows the billed quantity, no input', () => {
    renderLine({ ...base, billed: '0191-7', billedQuantity: 2, total: 2000 });
    expect(screen.queryByTestId('dispense-quantity')).not.toBeInTheDocument();
    expect(screen.getByTestId('drug-price')).toHaveTextContent(/2 Pack × ₦1,000\.00 = ₦2,000\.00/);
  });
});
