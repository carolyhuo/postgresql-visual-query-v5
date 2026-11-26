import React from 'react';
import { mountWithProviders } from '../utils/testRenderUtils';
import { Input } from 'reactstrap';
import SearchBar from '../../components/SearchBar';

describe('Component: SearchBar', () => {
  let component;

  beforeEach(() => {
    component = mountWithProviders(<SearchBar />);
  });

  test('SearchBar renders with default props', () => {
    expect(component).toMatchSnapshot();
  });

  test('Input save to state', () => {
    const input = component.find(Input);

    input.simulate('change', { target: { value: 'text' } });

    component.update();
    expect(component.find(Input).prop('value')).toEqual('text');
  });
});
