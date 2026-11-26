import React from 'react';
import { createTestStore, mountWithProviders } from '../utils/testRenderUtils';
import QueryButton from '../../components/QueryButton';

describe('Component: QueryButton', () => {
  let component;
  let store;

  beforeEach(() => {
    store = createTestStore();
  });

  test('QueryButton rendered with default props', () => {
    component = mountWithProviders(<QueryButton />, { store });

    expect(component).toMatchSnapshot();
  });

  test('QueryButton validates SQL on click', () => {
    store = createTestStore({ query: { sql: 'DROP table' } });
    component = mountWithProviders(<QueryButton />, { store });

    component.find('Button').simulate('click');

    expect(store.getActions()).toContainEqual({ type: 'UPDATE_VALIDITY', payload: { isValid: false } });
  });
});
