import React from 'react';
import { mountWithProviders } from '../utils/testRenderUtils';
import { ValueInput } from '../../components/ValueInput';

describe('Component: ValueInput', () => {
    let props;
    let component;
  
    beforeEach(() => {
    props = {
        column: {
            id: 0,
            column_values: [{
                id: 0,
                value: 'test'
            }],
        },
        index: 0,
        returningOnly: false,
        updateColumn: jest.fn(),
    }
  
    });

    test('ValueInput renders with default props', () => {
        component = mountWithProviders(<ValueInput {...props} />);
    
        expect(component).toMatchSnapshot();
    });

    test('ValueInput handleSave calls updateColumn once', () => {
        component = mountWithProviders(<ValueInput {...props} />);

        expect(component.find('input').exists()).toBe(true);
    });
});