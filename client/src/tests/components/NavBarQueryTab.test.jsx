import React from 'react';
import { createTestStore, mountWithProviders } from '../utils/testRenderUtils';
import { NavBarQueryTab } from '../../components/NavBarQueryTab';

describe('Component: NavBarQueryTab', () => {
  test('activates the selected query from the tab', () => {
    const queryTabContent = { id: 3, queryName: 'Query 3' };
    const store = createTestStore();
    const component = mountWithProviders(
      <NavBarQueryTab queryTabContent={queryTabContent} queryName="Query 3" active={false} />,
      { store },
    );

    component.find('Button').first().simulate('click');

    expect(store.getActions()).toContainEqual({
      type: 'SET_ACTIVE_QUERY',
      payload: queryTabContent,
    });
  });
});
