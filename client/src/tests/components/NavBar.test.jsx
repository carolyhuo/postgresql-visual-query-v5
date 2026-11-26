import React from 'react';
import { mountWithProviders } from '../utils/testRenderUtils';
import NavBar from '../../components/NavBar';

describe('Component: NavBar', () => {
  test('renders with the Redux state and toggles the query menu', () => {
    const component = mountWithProviders(<NavBar />);

    expect(component.find('NavBarMenu').exists()).toBe(true);

    component.find('button.btn-outline-secondary.border-0').simulate('click');

    expect(component.find('NavBarMenu').exists()).toBe(false);
  });
});
