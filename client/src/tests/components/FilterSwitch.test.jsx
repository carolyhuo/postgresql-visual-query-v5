import React from 'react';
import { createTestStore, mountWithProviders } from '../utils/testRenderUtils';
import FilterSwitch from '../../components/FilterSwitch';

describe('Component: FilterSwitch', () => {
  const column = { id: 1, returning: false, returningOnly: false };

  test('renders and dispatches the returning update', () => {
    const store = createTestStore();
    const component = mountWithProviders(<FilterSwitch column={{ ...column }} only={false} />, { store });

    expect(component.find('input[type="checkbox"]').exists()).toBe(true);

    component.find('input[type="checkbox"]').simulate('change');

    expect(store.getActions()[0].payload).toMatchObject({ returning: true });
  });

  test('dispatches the returning-only update', () => {
    const store = createTestStore();
    const component = mountWithProviders(<FilterSwitch column={{ ...column }} only />, { store });

    component.find('input[type="checkbox"]').simulate('change');

    expect(store.getActions()[0].payload).toMatchObject({ returningOnly: true });
  });
});