import { createCteTable, getActiveCteDependencyError, validateCteDependencies } from '../../utils/cteTableUtils';

const outputCte = (alias = '') => ({
  id: 'source-id',
  name: 'source_cte',
  query: {
    queryName: 'source_cte',
    columns: [{
      column_name: 'population',
      column_name_original: 'population',
      column_alias: alias,
      display_in_query: true,
      data_type: 'integer',
    }],
    tables: [],
    joins: [],
    ctes: [],
    sets: [],
    using: [],
  },
});

const dependentQuery = (queryName, cteName = 'source_cte') => ({
  queryName,
  columns: [{ id: 2, table_id: 1, column_name: 'population', column_name_original: 'population' }],
  tables: [{
    id: 1,
    table_name: cteName,
    table_schema: '',
    table_type: 'CTE',
    table_alias: '',
    columns: [{ column_name: 'population' }],
  }],
  joins: [],
  ctes: [],
  sets: [],
  using: [],
});

describe('createCteTable', () => {
  test('creates an empty virtual table when query columns are missing', () => {
    const table = createCteTable({
      id: 'cte-empty',
      name: 'empty_cte',
      query: {},
    });

    expect(table.columns).toEqual([]);
  });

  test('creates a virtual table from only the CTE output columns', () => {
    const cte = {
      id: 'cte-1',
      name: 'suured_linnad',
      query: {
        columns: [
          {
            column_name: 'city_name',
            column_alias: 'name',
            data_type: 'text',
            display_in_query: true,
          },
          {
            column_name: 'population',
            column_alias: '',
            data_type: 'integer',
            display_in_query: true,
          },
          {
            column_name: 'internal_value',
            column_alias: '',
            data_type: 'integer',
            display_in_query: false,
          },
        ],
      },
    };

    const table = createCteTable(cte);

    expect(table).toMatchObject({
      table_name: 'suured_linnad',
      table_schema: '',
      table_type: 'CTE',
      columns: [
        { column_name: 'name', column_name_original: 'name', data_type: 'text' },
        { column_name: 'population', column_name_original: 'population', data_type: 'integer' },
      ],
    });
    expect(table.columns).toHaveLength(2);
  });

  test('identifies the main query when a visual output rename invalidates a selected column', () => {
    const cte = outputCte('renamed_population');
    const main = dependentQuery('Main Query');
    const state = {
      ...main,
      ...cte.query,
      ctes: [outputCte()],
      activeTab: 'source-id',
      mainQueryBackup: main,
    };

    expect(getActiveCteDependencyError(state)).toContain('still used in "Main Query"');
    expect(main.columns[0].column_name_original).toBe('population');
  });

  test('identifies a dependent CTE and clears the conflict when the output is restored', () => {
    const second = { id: 'second-id', name: 'second_cte', query: dependentQuery('second_cte') };
    const conflict = validateCteDependencies([outputCte('renamed_population'), second], null);
    expect(conflict).toContain('still used in "second_cte"');
    expect(validateCteDependencies([outputCte(), second], null)).toBeNull();
    expect(second.query.columns[0].column_name_original).toBe('population');
  });

  test('detects genuine unquoted and case-sensitive quoted column references', () => {
    const dependent = (expression) => ({
      ...dependentQuery('Main Query'),
      columns: [{
        id: 2,
        table_id: 99,
        column_name: expression,
        column_name_original: 'derived_expression',
      }],
    });

    expect(validateCteDependencies([outputCte('renamed')], dependent('population + 1'))).toContain('still used');
    expect(validateCteDependencies([outputCte('renamed')], dependent('"population" + 1'))).toContain('still used');
    expect(validateCteDependencies([outputCte('renamed')], dependent('"Population" + 1'))).toBeNull();
  });

  test('does not treat SQL comments or string and dollar-quoted contents as column references', () => {
    const dependent = (expression) => ({
      ...dependentQuery('Main Query'),
      columns: [{
        id: 2,
        table_id: 99,
        column_name: expression,
        column_name_original: 'derived_expression',
      }],
    });

    [
      'age + /* population */ 1',
      'age + 1 -- population\n',
      "'population'",
      "E'population\\n'",
      '$tag$population$tag$',
    ].forEach((expression) => {
      expect(validateCteDependencies([outputCte('renamed')], dependent(expression))).toBeNull();
    });
  });

  test('does not report a dependency when tokenization cannot safely parse the expression', () => {
    const dependent = {
      ...dependentQuery('Main Query'),
      columns: [{
        id: 2,
        table_id: 99,
          column_name: "age /* population",
        column_name_original: 'derived_expression',
      }],
    };
    expect(validateCteDependencies([outputCte('renamed')], dependent)).toBeNull();
      dependent.columns[0].column_name = "'population";
      expect(validateCteDependencies([outputCte('renamed')], dependent)).toBeNull();
  });
});
