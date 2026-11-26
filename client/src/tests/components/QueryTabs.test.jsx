import React from 'react';
import { mountWithProviders } from '../utils/testRenderUtils';
import { QueryTabs } from '../../components/QueryTabs';

describe('Component: QueryTabs', () => {
  let component;
  let props;

  beforeEach(() => {
    props = {
      language: { code: 'eng' },
      queryType: 'SELECT',
    };
  });

  test('QueryTabs renders with default props', () => {
    component = mountWithProviders(<QueryTabs {...props} />, {
      initialState: { settings: { language: props.language }, query: { queryType: props.queryType } },
    });

    expect(component).toMatchSnapshot();
  });

  test('QueryTabs sets first tab active', () => {
    component = mountWithProviders(<QueryTabs {...props} />, {
      initialState: { settings: { language: props.language }, query: { queryType: props.queryType } },
    });
    component.find('NavLink').first().simulate('click');

    expect(component.find('NavLink').first().prop('className')).toEqual('active');
  });
});
