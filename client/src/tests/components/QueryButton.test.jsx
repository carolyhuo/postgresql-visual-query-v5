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

  test('blocks execution and reports an incomplete visual window frame', () => {
    store = createTestStore({
      settings: { language: { code: 'eng' } },
      query: {
        columns: [{ is_window_function: true, window_frame_invalid: true }],
      },
    });
    component = mountWithProviders(<QueryButton />, { store });

    component.find('Button').simulate('click');

    expect(store.getActions()).toContainEqual({
      type: 'UPDATE_VALIDITY',
      payload: { isValid: false, validationError: 'Complete or clear the window frame before running the query.' },
    });
    expect(store.getActions().some((action) => action.type === 'ADD_RESULT')).toBe(false);
  });

  test('blocks execution and reports an invalid CTE dependency', () => {
    const dependencyError = 'Column "population" from CTE "source_cte" is still used in "Main Query".';
    store = createTestStore({ query: { cteDependencyError: dependencyError } });
    component = mountWithProviders(<QueryButton />, { store });

    component.find('Button').simulate('click');

    expect(store.getActions()).toContainEqual({
      type: 'UPDATE_VALIDITY',
      payload: { isValid: false, validationError: dependencyError },
    });
    expect(store.getActions().some((action) => action.type === 'ADD_RESULT')).toBe(false);
  });
});
