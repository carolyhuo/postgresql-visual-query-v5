import React from 'react';
import * as renderer from 'react-test-renderer';
import { createTestStore, withProviders } from '../utils/testRenderUtils';
import { QueryPage } from '../../routes/QueryPage';
import ResultTabs from '../../components/ResultTabs';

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

  it('shows CTE dependency errors and repair instructions', () => {
    const tree = renderer.create(
      withProviders(<QueryPage language={{ code: 'eng' }} tables={[]} queryValid queries={[]} />, {
        initialState: {
          settings: { language: { code: 'eng' } },
          query: {
            tables: [],
            cteDependencyError: 'Column "population" from CTE "source_cte" is still used in "Main".',
          },
        },
      }),
    );

    const renderedTree = JSON.stringify(tree.toJSON());
    expect(renderedTree).toContain('still used in');
    expect(renderedTree).toContain('Update the dependent workspace references');
  });

  it('does not dispatch a partial workspace import when a later SQL statement fails', () => {
    const store = createTestStore({
      query: {
        id: 4,
        queryName: 'Existing query',
        sqlDraft: 'SELECT 1 AS n; SELECT FROM;',
        tables: [],
      },
      queries: [{ id: 5, queryName: 'Saved query' }],
      settings: { language: { code: 'eng' } },
    });
    const tree = renderer.create(
      withProviders(<QueryPage />, { store }),
    );

    renderer.act(() => tree.root.findByType(ResultTabs).props.onApplySql());

    expect(store.getActions()).toEqual([]);
    expect(tree.root.findByType(ResultTabs).props.applySqlFeedback.message).toContain('Statement 2:');
    expect(store.getState().query.queryName).toBe('Existing query');
  });

  it('converts SQL editor text through the canvas-import action, not workspace restoration', () => {
    const store = createTestStore({
      query: { sqlDraft: 'SELECT 42 AS answer;' },
      settings: { language: { code: 'eng' } },
    });
    const tree = renderer.create(withProviders(<QueryPage />, { store }));

    renderer.act(() => tree.root.findByType(ResultTabs).props.onApplySql());

    const importAction = store.getActions().find((action) => action.type === 'SET_ACTIVE_QUERY');
    expect(importAction.payload.columns).toEqual(expect.arrayContaining([
      expect.objectContaining({ column_alias: 'answer', display_in_query: true }),
    ]));
    expect(importAction.payload.sql).toContain('answer');
    expect(store.getActions().some((action) => action.type === 'RESTORE_QUERY_WORKSPACE')).toBe(false);
  });
});
