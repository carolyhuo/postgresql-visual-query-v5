import React from 'react';
import * as renderer from 'react-test-renderer';
import { withProviders } from '../utils/testRenderUtils';
import { NavBarQueryTabs } from '../../components/NavBarQueryTabs';

describe('Component: NavBarQueryTabs', () => {
  let component;

  beforeEach(() => {
    component = withProviders(<NavBarQueryTabs />, {
      initialState: {
        query: { id: 2, queryName: 'Query 2' },
        queries: [{ id: 1, queryName: 'Query 1' }],
        settings: { language: { code: 'eng', name: 'English' } },
      },
    });
  });

  it('renders correctly', () => {
    const tree = renderer.create(component).toJSON();

    expect(tree).toMatchSnapshot();
  });
});
