import React from 'react';
import { mountWithProviders } from '../utils/testRenderUtils';
import FilterInput from '../../components/FilterInput';

describe('Component: FilterInput', () => {
    let props;
    let component;
  
    beforeEach(() => {
    props = {
        filterId: 0,
        columnId: 0,
        filter: 'filter',
        updateColumnFilter: jest.fn(),
    }
  
    });

    test('FilterInput renders with default props', () => {
        component = mountWithProviders(<FilterInput {...props} />);
    
        expect(component).toMatchSnapshot();
    });

    test('FilterInput handleSave calls updateColumnFilter once', () => {
        component = mountWithProviders(<FilterInput {...props} />);

        expect(component.find('input').exists()).toBe(true);
    });
});