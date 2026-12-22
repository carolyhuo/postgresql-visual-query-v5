import React from 'react';
import * as renderer from 'react-test-renderer';
import { withProviders } from '../utils/testRenderUtils';
import { QueryPage } from '../../routes/QueryPage';

jest.mock('../../components/LanguageSwitcher', () => () => 'LanguageSwitcher');
jest.mock('../../components/DisconnectButton', () => () => 'DisconnectButton');
jest.mock('../../components/SchemaSelector', () => () => 'SchemaSelector');
jest.mock('../../components/SearchBar', () => () => 'SearchBar');
jest.mock('../../components/DatabaseViewer', () => () => 'DatabaseViewer');
jest.mock('../../components/NavBar', () => () => 'NavBar');
jest.mock('../../components/QueryTable', () => () => 'QueryTable');
jest.mock('../../components/QueryTabs', () => () => 'QueryTabs');
jest.mock('../../components/QueryButton', () => () => 'QueryButton');
jest.mock('../../components/DeleteQueryButton', () => () => 'DeleteQueryButton');
jest.mock('../../components/DownloadSQLButton', () => () => 'DownloadSQLButton');
jest.mock('../../components/DownloadCSVButton', () => () => 'DownloadCSVButton');
jest.mock('../../components/ResultTabs', () => () => 'ResultTabs');

describe('Route: QueryPage', () => {
  let component;

  it('QueryPage renders with default props', () => {
    component = renderer
      .create(
        withProviders(<QueryPage language={{ code: 'eng' }} tables={[]} queryValid queries={[]} />, {
          initialState: { settings: { language: { code: 'eng' } } },
        }),
      )
      .toJSON();

    expect(component).toMatchSnapshot();
  });

  it('does not render the unnecessary SQL code scroll shortcut', () => {
    component = renderer.create(
      withProviders(<QueryPage language={{ code: 'eng' }} tables={[]} queryValid queries={[]} />, {
        initialState: {
          settings: { language: { code: 'eng' } },
          query: { tables: [] },
        },
      }),
    );

    const renderedTree = JSON.stringify(component.toJSON());
    expect(renderedTree).not.toContain('View SQL Code');
    expect(renderedTree).not.toContain('Scroll to top');
  });
});
