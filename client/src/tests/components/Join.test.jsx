import React from 'react';
import { CustomInput } from 'reactstrap';
import Select from 'react-select';
import { createTestStore, mountWithProviders } from '../utils/testRenderUtils';
import { Join } from '../../components/Join';

jest.mock('reactstrap', () => {
  const reactstrap = jest.requireActual('reactstrap');

  return {
    ...reactstrap,
    Tooltip: () => null,
    UncontrolledTooltip: () => null,
  };
});

jest.mock('react-beautiful-dnd', () => ({
  Draggable: ({ children }) => children({ draggableProps: {}, dragHandleProps: {}, innerRef: jest.fn() }),
}));

describe('Component: Join', () => {
  let component;
  let props;
  let store;

  beforeEach(() => {
    props = {
      databaseTables:[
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
      join: {
        color: '#ddbf4f',
        conditions: [],
        id: 0,
        main_table: {
          table_alias: '',
          table_name: '',
          table_schema: '',
        },
        type: 'inner',
      },
      language: { code: 'eng' },
      key: 'join-1',
      id: 'join-1',
      queryId: 1,
      index: 1,
      updateJoin: jest.fn(),
      updateJoinNewTable: jest.fn(),
      removeJoin: jest.fn(),
    };

    store = createTestStore({
      database: {
        tables: props.databaseTables,
        columns: [],
        selectedSchema: 'public',
        constraints: [],
      },
      query: { tables: props.tables },
    });
  });

  test('Join render with default props', () => {
    component = mountWithProviders(<Join {...props} />, { store });

    expect(component).toMatchSnapshot();
  });

  test('Join handleTypeChange calls updateJoin once', () => {
    component = mountWithProviders(<Join {...props} />, { store });

    component.find(CustomInput).first().simulate('change', {
        target: { value: 'inner' },
        preventDefault: jest.fn(),
      });

    expect(store.getActions()[0].type).toBe('UPDATE_JOIN');
  });

  test('Join handleTableChange calls updateJoin once', () => {
    component = mountWithProviders(<Join {...props} />, { store });

    component.find(Select).first().props().onChange(
      {
        value: JSON.stringify({
          id: 1,
          table_schema: 'public',
          table_name: 'amet',
          table_alias: '',
          table_type: 'BASE TABLE',
          columns: [],
          selectIndex: 0,
        }),
        label: 'amet',
      },
      {},
    );

    expect(store.getActions()[0].type).toBe('UPDATE_JOIN');
  });

  test('Join handleAddCondition calls updateJoin once', () => {
    props.join.main_table.table_name = 'amet';
    component = mountWithProviders(<Join {...props} />, { store });

    component.find('button#addCondition').simulate('click');

    expect(store.getActions()[0].type).toBe('UPDATE_JOIN');
  });
});
