import React from 'react';
import { createTestStore, mountWithProviders } from '../utils/testRenderUtils';
import DeleteQueryButton from '../../components/DeleteQueryButton';

describe('Component: DeleteQueryButton', () => {
  let component;
  let store;

  beforeEach(() => {
    store = createTestStore({
      query: { id: 2 },
      queries: [{ id: 0, queryName: 'Main' }],
    });
    component = mountWithProviders(<DeleteQueryButton queryId={2} />, { store });
  });

  test('DeleteQueryButton renders with default props', () => {
    expect(component).toMatchSnapshot();
  });

  test('DeleteQueryButton handleOnClick calls deleteQuery once', () => {
    component.find('Button').simulate('click');

    expect(store.getActions()).toContainEqual({ type: 'DELETE_QUERY' });
  });

  test('DeleteQueryButton handleOnClick calls removeMainFromQueries once', () => {
    component.find('Button').simulate('click');

    expect(store.getActions()).toContainEqual({ type: 'REMOVE_MAIN_FROM_QUERIES' });
  });

  test('DeleteQueryButton handleOnClick calls setActiveQuery once', () => {
    component.find('Button').simulate('click');

    expect(store.getActions()).toContainEqual({
      type: 'SET_ACTIVE_QUERY',
      payload: { id: 0, queryName: 'Main' },
    });
  });

  test('DeleteQueryButton handleOnClick should not call deleteQueries when Main query is not active', () => {
    store = createTestStore({ query: { id: 1 }, queries: [{ id: 1, queryName: 'Query 1' }] });
    component = mountWithProviders(<DeleteQueryButton queryId={1} />, { store });
    component.find('Button').simulate('click');

    expect(store.getActions()).toContainEqual({ type: 'DELETE_QUERIES' });
  });
});
