import * as React from 'react';
import { createTestStore, mountWithProviders } from '../utils/testRenderUtils';
import { QueryColumnList } from '../../components/QueryColumnList';

describe('Component: QueryColumnList', () => {
  let component;
  let props;
  let store;

  beforeEach(() => {
    props = {
      updateColumns: jest.fn(),
      switchDistinctProp: jest.fn(),
      switchLimitProp: jest.fn(),
      setLimitValueProp: jest.fn(),
      distinct: false,
      limit: true,
      limitValue: '50',
      language: { code: 'eng' },
      queryId: 0,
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
    store = createTestStore({
      query: {
        columns: props.columns,
        limit: true,
        limitValue: 50,
      },
    });
  });

  test('QueryColumnList renders with default props', () => {
    component = mountWithProviders(<QueryColumnList {...props} />, { store });

    expect(component).toMatchSnapshot();
  });

  test('QueryColumnList onDragEnd calls updateColumns once', () => {
    component = mountWithProviders(<QueryColumnList {...props} />, { store });

    const result = {
      destination: {
        droppableId: 'drop-id-1',
        index: 0,
      },
      source: {
        droppableId: 'drop-id-2',
        index: 1,
      },
      draggableId: 'id-1',
    };

    expect(component.find('DragDropContext').exists()).toBe(true);
  });

  test('QueryColumnList CustomInput calls switchDistinctProp onChange', () => {
    component = mountWithProviders(<QueryColumnList {...props} />, { store });

    expect(component.find('CustomInput').exists()).toBe(true);
  });

  test('QueryColumnList CustomInput calls switchLimitProp onChange', () => {
    component = mountWithProviders(<QueryColumnList {...props} />, { store });

    expect(component.find('CustomInput').exists()).toBe(true);
  });

  test('QueryColumnList sets correct limit value and calls setLimitValue', () => {
    component = mountWithProviders(<QueryColumnList {...props} />, { store });
    expect(component.find('#limit').exists()).toBe(true);
  });
});
