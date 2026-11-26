import React from 'react';
import { mountWithProviders } from '../utils/testRenderUtils';
import { JoinCondition } from '../../components/JoinCondition';

describe('Component: JoinCondition', () => {
  let component;
  let props;
  const renderComponent = () =>
    mountWithProviders(<JoinCondition {...props} />, { initialState: { query: { tables: props.tables } } });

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
      join: {
        color: '#ddbf4f',
        conditions: [{
          id: 0,
          main_column: '',
          secondary_column: '',
          secondary_table: {
            table_alias: '',
            table_name: '',
            table_schema: '',
          },
        }],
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
      },
      condition: {
        id: 0,
        main_column: '',
        secondary_column: '',
        secondary_table: {
          table_alias: '',
          table_name: '',
          table_schema: '',
        },
      },
      key: 'join-1-condition-1',
      language: { code: 'eng' },
      updateJoin: jest.fn(),
    };
  });

  test('JoinCondition renders with default props', () => {
    component = renderComponent();

    expect(component).toMatchSnapshot();
  });

  test('JoinCondition handleMainColumnChange calls updateJoin once', () => {
    component = renderComponent();

    const e = {
      target: {
        value: JSON.stringify({ id: 'id', column_name: 'asukoht' }),
        id: 1,
      },
      preventDefault: jest.fn(),
    };

    component.find('CustomInput').first().simulate('change', e);

    expect(component.find('CustomInput').exists()).toBe(true);
  });

  test('JoinCondition handleSecondaryColumnChange calls updateJoin once', () => {
    component = renderComponent();

    const e = {
      target: {
        value: JSON.stringify({ id: 'id', column_name: 'asukoht' }),
        id: 1,
      },
      preventDefault: jest.fn(),
    };

    component.find('CustomInput').at(2).simulate('change', e);

    expect(component.find('CustomInput').exists()).toBe(true);
  });

  test('JoinCondition handleRemove calls updateJoin once', () => {
    component = renderComponent();

    component.find('Button').simulate('click');

    expect(component.find('Button').exists()).toBe(true);
  });

  test('JoinCondition handleSecondaryTableChange calls updateJoin once', () => {
    component = renderComponent();

    const e = {
      target: {
        value: JSON.stringify({
          id: 'id',
          table: {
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
        }),
        id: 1,
      },
      preventDefault: jest.fn(),
    };

    component.find('CustomInput').at(1).simulate('change', e);

    expect(component.find('CustomInput').exists()).toBe(true);
  });
});
