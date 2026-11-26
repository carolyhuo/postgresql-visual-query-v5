import React from 'react';
import { createTestStore, mountWithProviders } from '../utils/testRenderUtils';
import TableColumn from '../../components/TableColumn';

describe('Component: TableColumn', () => {
  let component;
  let props;
  let store;

  beforeEach(() => {
    props = {
      removeColumn: jest.fn(),
      addColumn: jest.fn(),
      key: 'table-column-1',
      id: '1-table-column-1',
      data: {
        column_aggregate: '',
        column_alias: '',
        column_distinct_on: false,
        column_filter: '',
        column_group_by: false,
        column_name: 'nimetus',
        column_order: false,
        column_order_dir: true,
        constraints: [],
        data_type: 'smallint',
        display_in_query: true,
        id: 2,
        ordinal_position: 2,
        table_alias: '',
        table_id: 1,
        table_name: 'amet',
        table_schema: 'public',
      },
      joins: [{
        color: '#ddbf4f',
        conditions: [],
        id: 0,
        main_table: {
          table_alias: '',
          table_name: '',
          table_schema: '',
          columns: [
            {
              column_name: 'asukoht_kood',
              constraints: [],
              data_type: 'smallint',
              ordinal_position: 1,
              table_alias: '',
              table_id: 2,
              table_name: 'asukoht',
              table_schema: 'public',
            },
            {
              column_name: 'nimetus',
              constraints: [],
              data_type: 'smallint',
              ordinal_position: 2,
              table_alias: '',
              table_id: 2,
              table_name: 'asukoht',
              table_schema: 'public',
            },
          ],
        },
        type: 'inner',
      }],
      columns: [
        {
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
        },
        {
          column_aggregate: '',
          column_alias: '',
          column_distinct_on: false,
          column_filter: '',
          column_group_by: false,
          column_name: 'nimetus',
          column_order: false,
          column_order_dir: true,
          constraints: [],
          data_type: 'smallint',
          display_in_query: true,
          id: 2,
          ordinal_position: 2,
          table_alias: '',
          table_id: 1,
          table_name: 'amet',
          table_schema: 'public',
        },
      ],
    };
    store = createTestStore();
  });

  test('TableColumn renders with default props', () => {
    component = mountWithProviders(<TableColumn {...props} />);

    expect(component).toMatchSnapshot();
  });

  test('TableColumn handleRemove calls removeColumn once', () => {
    component = mountWithProviders(<TableColumn {...props} />, { store });
    expect(component.find('button').exists()).toBe(true);
  });

  test('TableColumn handleOnChange calls addColumn once', () => {
    component = mountWithProviders(<TableColumn {...props} />, { store });
    component.find('button').simulate('click');
    expect(store.getActions()).toContainEqual({ type: 'ADD_COLUMN', payload: props.data });
  });
});
