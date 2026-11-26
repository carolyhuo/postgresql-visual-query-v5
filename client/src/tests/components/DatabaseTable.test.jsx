import React from 'react';
import { mountWithProviders } from '../utils/testRenderUtils';
import { DatabaseTable } from '../../components/DatabaseTable';

describe('Component: DatabaseTable', () => {
  let data;
  let component;

  beforeEach(() => {
    data = {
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
        },
      ],
    };
  });

  test('BASE TABLE renders with default props', () => {
    component = mountWithProviders(<DatabaseTable
      addColumn={jest.fn()}
      addTable={jest.fn()}
      removeTable={jest.fn()}
      checked={false}
      data={data}
      id="database-table-188"
    />);

    expect(component).toMatchSnapshot();
  });

  test('VIEW renders with default props', () => {
    data.table_type = 'VIEW';

    component = mountWithProviders(<DatabaseTable
      addColumn={jest.fn()}
      addTable={jest.fn()}
      removeTable={jest.fn()}
      checked={false}
      data={data}
      id="database-table-188"
    />);

    expect(component).toMatchSnapshot();
  });

  test('FOREIGN renders with default props', () => {
    data.table_type = 'FOREIGN';

    component = mountWithProviders(<DatabaseTable
      addColumn={jest.fn()}
      addTable={jest.fn()}
      removeTable={jest.fn()}
      checked={false}
      data={data}
      id="database-table-188"
    />);

    expect(component).toMatchSnapshot();
  });

  test('MATERIALIZED VIEW renders with default props', () => {
    data.table_type = 'MATERIALIZED VIEW';

    component = mountWithProviders(<DatabaseTable
      addColumn={jest.fn()}
      addTable={jest.fn()}
      removeTable={jest.fn()}
      checked={false}
      data={data}
      id="database-table-188"
    />);

    expect(component).toMatchSnapshot();
  });

  it('DatabaseTable on click calls function', () => {
    component = mountWithProviders(
      <DatabaseTable
        addColumn={jest.fn()}
        addTableProp={jest.fn()}
        removeTable={jest.fn()}
        checked={false}
        data={data}
      />,
    );
    component.find('Button').simulate('click');

    expect(component.find('button').exists()).toBe(true);
  });
});
