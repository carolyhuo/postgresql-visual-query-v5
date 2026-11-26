import React from 'react';
import { mountWithProviders } from '../utils/testRenderUtils';
import LandingPage from '../../routes/LandingPage';

describe('Route: LandingPage', () => {
  let component;

  test('LandingPage renders', () => {
    component = mountWithProviders(<LandingPage />);

    expect(component).toMatchSnapshot();
  });
});
