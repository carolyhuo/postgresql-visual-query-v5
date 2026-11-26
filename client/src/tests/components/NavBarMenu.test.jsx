import React from 'react';
import { createTestStore, mountWithProviders } from '../utils/testRenderUtils';
import NavBarMenu from '../../components/NavBarMenu';

describe('Component: NavBarMenu', () => {
  let component;
  let store;

  beforeEach(() => {
    store = createTestStore({ query: { id: 2, queryName: 'Query 2' } });
    component = mountWithProviders(<NavBarMenu language={{ code: 'eng' }} />, { store });
  });

  test('renders the active query controls', () => {
    expect(component.find('#newQueryAlias').exists()).toBe(true);
  });

  test('updates the active query name when edited', () => {
    component.find('input#newQueryAlias').simulate('change', { target: { value: 'renamed query' } });

    expect(store.getActions()).toContainEqual(
      expect.objectContaining({ type: 'SET_ACTIVE_QUERY' }),
    );
    expect(component.find('input#newQueryAlias').prop('value')).toBe('renamed query');
  });

  test('dispatches query type changes', () => {
    component.find('select').first().simulate('change', { target: { value: 'UPDATE' } });

    expect(store.getActions()).toContainEqual({ type: 'CHANGE_QUERY_TYPE', payload: 'UPDATE' });
  });
});
