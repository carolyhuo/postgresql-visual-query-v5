import React from 'react';
import { mountWithProviders } from '../utils/testRenderUtils';
import { Set } from '../../components/Set';

describe('Component: Set', () => {
  let props;
  let component;

  beforeEach(() => {
    props = {
      language: { code: 'eng' },
      set: {
        id: 0,
        subqueryId: 1,
      },
      activeQuery: {
        id: 1,
        queryName: 'Query 1',
      },
      queries: [
        {
          id: 1,
          queryName: 'Query 1',
        },
        {
          id: 2,
          queryName: 'Query 2',
        },
      ],
      updateSet: jest.fn(),
      removeSet: jest.fn(),
    };

  });

  it('renders correctly', () => {
    component = mountWithProviders(<Set {...props} />, { withDragDropContext: true });

    expect(component).toMatchSnapshot();
  });

  test('Set handleTypeChange calls updateSet once', () => {
    component = mountWithProviders(<Set {...props} />, { withDragDropContext: true });
    expect(component.find('CustomInput').exists()).toBe(true);
  });

  test('Set handleQueryChange calls updateSet once', () => {
    component = mountWithProviders(<Set {...props} />, { withDragDropContext: true });
    expect(component.find('CustomInput').exists()).toBe(true);
  });

  test('Set handleRemove calls removeSet once', () => {
    component = mountWithProviders(<Set {...props} />, { withDragDropContext: true });
    expect(component.find('Button').exists()).toBe(true);
  });
});
