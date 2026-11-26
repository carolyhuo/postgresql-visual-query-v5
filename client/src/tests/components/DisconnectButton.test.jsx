import React from 'react';
import { createTestStore, mountWithProviders } from '../utils/testRenderUtils';
import DisconnectButton from '../../components/DisconnectButton';

describe('Component: DisconnectButton', () => {
  let component;
  let store;

  beforeEach(() => {
    store = createTestStore({ host: { connected: true } });
  });

  test('Disconnect button renders with default props', () => {
    component = mountWithProviders(<DisconnectButton />, { store });

    expect(component).toMatchSnapshot();
  });

  test('DisconnectButton dispatches disconnect on click', () => {
    component = mountWithProviders(<DisconnectButton />, { store });

    component.find('Button').simulate('click');

    expect(store.getActions().map(({ type }) => type)).toEqual([
      'DELETE_QUERY',
      'DELETE_DATABASE',
      'DELETE_QUERIES',
      'DISCONNECT_FROM_DATABASE',
      'CLOSE_ALL_TABLE_VIEWS',
    ]);
  });
});
