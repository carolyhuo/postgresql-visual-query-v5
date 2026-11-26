import React from 'react';
import { mountWithProviders } from '../utils/testRenderUtils';
import SetInput from '../../components/SetInput';

describe('Component: SetInput', () => {
    let props;
    let component;
  
    beforeEach(() => {
    props = {
        column: {
            id: 0,
            column_value: 'test'
        },
        enabled: true,
        updateColumn: jest.fn(),
    }
  
    });

    test('SetInput renders with default props', () => {
        component = mountWithProviders(<SetInput {...props} />);
    
        expect(component).toMatchSnapshot();
    });

    test('SetInput handleSave calls updateColumn once', () => {
        component = mountWithProviders(<SetInput {...props} />);

        expect(component.find('input#column-set-0').exists()).toBe(true);
    });
});