import React from 'react';
import * as renderer from 'react-test-renderer';
import { createTestStore, mountWithProviders, withProviders } from '../utils/testRenderUtils';
import FilterOperandSelectbox from '../../components/FilterOperandSelectbox';

describe('Component: FilterOperandSelectbox', () => {
  let component;
  let store;

  beforeEach(() => {
    const props = {
      column: { id: 1 },
    };

    store = createTestStore();
    component = <FilterOperandSelectbox {...props} />;
  });

  it('renders correctly', () => {
    const tree = renderer.create(withProviders(component, { store })).toJSON();

    expect(tree).toMatchSnapshot();
  });

  test('FilterOperandSelectBox handleChange should set filter operand', () => {
    component = mountWithProviders(component, { store });

    component.find('CustomInput').simulate('change', {
      target: {
        value: 'OR',
      },
    });

    expect(component.find('CustomInput').prop('value')).toEqual('OR');
  });
});
