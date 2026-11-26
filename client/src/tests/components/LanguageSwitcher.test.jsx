import React from 'react';
import { mountWithProviders } from '../utils/testRenderUtils';
import LanguageSwitcher from '../../components/LanguageSwitcher';

describe('Component: LanguageSwitcher', () => {
  let component;

  test('LanguageSwitcher renders with default props', () => {
    component = mountWithProviders(<LanguageSwitcher />);

    expect(component).toMatchSnapshot();
  });
});
