import React from 'react';
import { mountWithProviders } from '../utils/testRenderUtils';
import LoginFormContainer from '../../components/LoginFormContainer';

describe('Component: LoginFormContainer', () => {
  test('renders the login form with a Redux store', () => {
    const component = mountWithProviders(<LoginFormContainer />);

    expect(component.find('form').exists()).toBe(true);
    expect(component.find('input#userName').exists()).toBe(true);
    expect(component.find('input#password').exists()).toBe(true);
  });
});