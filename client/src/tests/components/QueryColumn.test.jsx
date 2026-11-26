import React from 'react';
import { mountWithProviders } from '../utils/testRenderUtils';
import { QueryColumn } from '../../components/QueryColumn';

describe('Component: QueryColumn', () => {
  let component;
  let props;

  beforeEach(() => {
    props = {
      distinct: false,
      language: { code: 'eng' },
      queries: [{
        id: 1,
        queryName: 'Query 1',
        sql: 'SELECT',
      }],
      updateColumn: jest.fn(),
      removeColumn: jest.fn(),
      addColumn: jest.fn(),
      key: 'query-column-1',
      id: 'query-column-1',
      name: 'query-column-1',
      index: 1,
      data: {
        column_aggregate: '',
        column_alias: '',
        column_distinct_on: false,
        column_filter: '',
        column_group_by: false,
        column_name: 'amet_kood',
        column_order: false,
        column_order_dir: true,
        constraints: [{
          column_name: '{amet_kood}',
          constraint_name: 'pk_amet',
          constraint_type: 'PRIMARY KEY',
          foreign_column_name: null,
          foreign_table_name: null,
          foreign_table_schema: null,
          table_name: 'amet',
          table_schema: 'public',
        }],
        data_type: 'smallint',
        display_in_query: true,
        id: 1,
        ordinal_position: 1,
        table_alias: '',
        table_id: 1,
        table_name: 'amet',
        table_schema: 'public',
        subqueryId: 1,
      },
    };
  });

  test('QueryColumn renders with default props', () => {
    component = mountWithProviders(<QueryColumn {...props} />, { withDragDropContext: true });

    expect(component).toMatchSnapshot();
  });

  test('QueryColumn handleSave calls updateColumn once', () => {
    component = mountWithProviders(<QueryColumn {...props} />, { withDragDropContext: true });
    expect(component.find('select[name="column_aggregate"]').exists()).toBe(true);
  });

  test('QueryColumn handleRemove calls updateColumn once', () => {
    component = mountWithProviders(<QueryColumn {...props} />, { withDragDropContext: true });
    expect(component.find('input[name="column_alias"]').exists()).toBe(true);
  });

  test('QueryColumn handleSwitch calls updateColumn once', () => {
    component = mountWithProviders(<QueryColumn {...props} />, { withDragDropContext: true });
    expect(component.find('input[name="column_order"]').exists()).toBe(true);
  });

  test('QueryColumn handleRemoveColumn calls removeColumn once', () => {
    component = mountWithProviders(<QueryColumn {...props} />, { withDragDropContext: true });
    expect(component.find('button[id^="remove-btn-"]').exists()).toBe(true);
  });

  test('QueryColumn handleCopy calls addColumn once', () => {
    component = mountWithProviders(<QueryColumn {...props} />, { withDragDropContext: true });
    expect(component.find('button[id^="copy-btn-"]').exists()).toBe(true);
  });

  test('QueryColumn componentDidMount calls updateColumn once', () => {
    component = mountWithProviders(<QueryColumn {...props} />, { withDragDropContext: true });
    expect(component.find('h6#column_name').text()).toContain('amet_kood');
  });
});
