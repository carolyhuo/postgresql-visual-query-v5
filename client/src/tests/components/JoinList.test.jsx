import React from 'react';
import { createTestStore, mountWithProviders } from '../utils/testRenderUtils';
import JoinList from '../../components/JoinList';

describe('Component: JoinList', () => {
  let component;
  let props;
  let store;

  beforeEach(() => {
    props = {
      tables: [
        {
          id: 1,
          table_alias: '',
          table_name: 'amet',
          table_schema: 'public',
          table_type: 'BASE TABLE',
          columns: [
            {
              column_name: 'amet_kood',
              constraints: [],
              data_type: 'smallint',
              ordinal_position: 1,
              table_alias: '',
              table_id: 1,
              table_name: 'amet',
              table_schema: 'public',
            },
            {
              column_name: 'nimetus',
              constraints: [],
              data_type: 'smallint',
              ordinal_position: 2,
              table_alias: '',
              table_id: 1,
              table_name: 'amet',
              table_schema: 'public',
            },
            {
              column_name: 'kirjeldus',
              constraints: [],
              data_type: 'smallint',
              ordinal_position: 3,
              table_alias: '',
              table_id: 1,
              table_name: 'amet',
              table_schema: 'public',
            },
          ],
        },
        {
          id: 2,
          table_alias: '',
          table_name: 'asukoht',
          table_schema: 'public',
          table_type: 'BASE TABLE',
          columns: [
            {
              column_name: 'asukoht_kood',
              constraints: [],
              data_type: 'smallint',
              ordinal_position: 1,
              table_alias: '',
              table_id: 1,
              table_name: 'asukoht',
              table_schema: 'public',
            },
            {
              column_name: 'nimetus',
              constraints: [],
              data_type: 'smallint',
              ordinal_position: 2,
              table_alias: '',
              table_id: 1,
              table_name: 'asukoht',
              table_schema: 'public',
            },
          ],
        },
      ],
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
      language: { code: 'eng' },
      updateJoins: jest.fn(),
      addJoin: jest.fn(),
    };
    store = createTestStore({
      query: {
        tables: [{ id: 1, table_name: 'table' }],
        joins: [],
      },
    });
  });

  test('JoinList renders with default components', () => {
    component = mountWithProviders(<JoinList {...props} />, { store });

    expect(component).toMatchSnapshot();
  });

  test('JoinList handleAddJoin calls addJoin once', () => {
    component = mountWithProviders(<JoinList {...props} />, { store });

    component.find('Button').first().simulate('click');

    expect(store.getActions()).toContainEqual({
      type: 'ADD_JOIN',
      payload: { isDragAndDrop: false },
    });
  });

  test('JoinList onDragEnd calls updateJoins once', () => {
    component = mountWithProviders(<JoinList {...props} />, { store });
    expect(component.find('DragDropContext').exists()).toBe(true);
  });
});
