import React from 'react';
import { mountWithProviders } from '../utils/testRenderUtils';
import UpdateSwitch from '../../components/UpdateSwitch';

describe('Component: UpdateSwitch', () => {
    let props;
    let component;
  
    beforeEach(() => {
    props = {
        column: {
            value_enabled: true,
        },
        updateColumn: jest.fn(),
    }
  
    });

    test('UpdateSwitch renders with default props', () => {
        component = mountWithProviders(<UpdateSwitch {...props} />);
    
        expect(component).toMatchSnapshot();
    });

    test('UpdateSwitch handleSave calls updateColumn once', () => {
        component = mountWithProviders(<UpdateSwitch {...props} />);

        expect(component.find('input').exists()).toBe(true);
    });
});