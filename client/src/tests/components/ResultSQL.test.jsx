import React from 'react';
import { createTestStore, mountWithProviders } from '../utils/testRenderUtils';
import ResultSQL from '../../components/ResultSQL';

jest.mock('react-codemirror2', () => ({ UnControlled: () => null }));

describe('Component: ResultSQL', () => {
  let component;
  let store;

  beforeEach(() => {
    store = createTestStore();
  });

  test('ResultSQL renders with default props', () => {
    component = mountWithProviders(<ResultSQL isFloating={false} onFloatToggle={jest.fn()} isActive={false} />, {
      store,
    });

    expect(component).toMatchSnapshot();
  });

  test('ResultSQL dispatches SQL generation when the editor is active', () => {
    component = mountWithProviders(<ResultSQL isFloating={false} onFloatToggle={jest.fn()} isActive />, { store });

    expect(store.getActions()).toContainEqual({
      type: 'GENERATE_SQL',
      payload: { queries: expect.any(Array) },
    });
  });
});
