import _ from 'lodash';
import * as queryBuilderApi from '../../utils/queryBuilder';
import { createEmptyColumn } from '../../utils/columnUtils';
import {
  testData1 as rawTestData1,
  testData2 as rawTestData2,
  testData3 as rawTestData3,
  testData4 as rawTestData4,
} from './testData';

const createQueryFixture = (fixture) => ({
  defaultValue: 'DEFAULT',
  distinct: false,
  error: null,
  filterRows: 1,
  fromQuery: false,
  id: 0,
  isDragAndDrop: false,
  lastColumnId: fixture.columns.length,
  lastTableId: fixture.tables.length,
  limit: false,
  limitValue: 50,
  querying: false,
  queryName: 'Main',
  queryType: 'SELECT',
  queryValid: true,
  result: null,
  returning: false,
  rows: 1,
  selectStateBackup: null,
  sql: '',
  subqueryId: 0,
  subquerySql: '',
  tables: _.cloneDeep(fixture.tables),
  where: [],
  withTies: false,
  ..._.omit(_.cloneDeep(fixture), 'columns'),
  activeTab: fixture.activeTab ?? 'main',
  ctes: fixture.ctes ?? [],
  mainQueryBackup: fixture.mainQueryBackup ?? null,
  sets: fixture.sets ?? [],
  using: fixture.using ?? [],
  columns: fixture.columns.map((column) =>
    createEmptyColumn({
      ...column,
      column_name_original: column.column_name_original || column.column_name,
    }),
  ),
  joins: (fixture.joins || []).map((join) => ({
    ...join,
    conditions: (join.conditions || []).map((condition) => ({
      ...condition,
      main_table: condition.main_table || join.main_table,
    })),
  })),
  offset: 0,
});

const testData1 = createQueryFixture(rawTestData1);
const testData2 = createQueryFixture(rawTestData2);
const testData3 = createQueryFixture(rawTestData3);
const testData4 = createQueryFixture(rawTestData4);

const queryBuilder = {
  ...queryBuilderApi,
  buildQuery: (options) =>
    (() => {
      const buildOptions =
        options && Object.prototype.hasOwnProperty.call(options, 'data') ? options : { data: options, queries: [] };
      const data = _.cloneDeep(buildOptions.data);
      const legacyFilters = data.columns.filter((column) => column.column_filter && column.column_filter.trim());

      if (legacyFilters.length > 0) {
        const filterExpression = legacyFilters
          .map((column, index) => {
            const table = column.table_alias || column.table_name;
            const reference = `${table}.${column.column_name}`;
            const filter = column.column_filter.replace(/:c/g, reference);
            const connector = index > 0 ? legacyFilters[index - 1].column_filter_operand : '';
            return `${connector ? `${connector} ` : ''}${filter}`;
          })
          .join(' ');
        data.columns.forEach((column) => {
          column.column_conditions = [];
        });
        data.columns[data.columns.indexOf(legacyFilters[0])].column_conditions = [filterExpression];
      }

      return queryBuilderApi.buildQuery({ ...buildOptions, data });
    })(),
};

const createValidQueryData = () => {
  const data = _.cloneDeep(testData1);
  return data;
};

describe('query builder', () => {
  test('fills QueryType defaults on query fixtures', () => {
    const data = createQueryFixture({
      activeTab: undefined,
      ctes: undefined,
      mainQueryBackup: undefined,
      sets: undefined,
      using: undefined,
      columns: [],
      tables: [],
    });

    expect(data).toMatchObject({
      activeTab: 'main',
      ctes: [],
      mainQueryBackup: null,
      sets: [],
      using: [],
    });
  });

  test('emits INSERT DEFAULT and NULL values as unquoted SQL keywords', () => {
    const data = createQueryFixture({
      queryType: 'INSERT',
      rows: 2,
      tables: [
        {
          table_name: 'example',
          table_schema: 'public',
          table_alias: '',
          table_type: 'BASE TABLE',
          id: 1,
          columns: [],
        },
      ],
      columns: [
        {
          column_name: 'default_value',
          column_values: [{ id: 0, value: 'dEfAuLt' }, { id: 1, value: 'DEFAULT' }],
        },
        {
          column_name: 'null_value',
          column_values: [{ id: 0, value: 'nUlL' }, { id: 1, value: 'NULL' }],
        },
        {
          column_name: 'text_value',
          column_values: [{ id: 0, value: 'DEFAULT value' }, { id: 1, value: 'NULL value' }],
        },
      ],
    });

    const sql = queryBuilderApi.buildInsertQuery(data);

    expect(sql).toContain("(DEFAULT, NULL, 'DEFAULT value'), (DEFAULT, NULL, 'NULL value')");
    expect(sql).not.toContain("'dEfAuLt'");
    expect(sql).not.toContain("'nUlL'");
  });

  test('add columns', () => {
    const data = _.cloneDeep(testData1);
    const query = queryBuilder.buildQuery(data);
    const expected = 'SELECT\n' + 'amet.amet_kood, amet.nimetus, amet.kirjeldus\n' + 'FROM public.amet;';

    expect(query).toEqual(expected);
  });

  test('column name escaped correctly', () => {
    const data = _.cloneDeep(testData1);

    data.columns[0].column_name = 'Amet_kood';

    const expected = 'SELECT\n' + 'amet."Amet_kood", amet.nimetus, amet.kirjeldus\n' + 'FROM public.amet;';

    const query = queryBuilder.buildQuery(data);

    expect(query).toEqual(expected);
  });

  test('table escaped correctly', () => {
    const data = _.cloneDeep(testData1);

    data.columns[0].table_name = 'Amet';
    data.columns[1].table_name = '"asd';
    data.tables[0].table_name = 'Amet';

    const expected = 'SELECT\n' + '"Amet".amet_kood, """asd".nimetus, amet.kirjeldus\n' + 'FROM public."Amet";';

    const query = queryBuilder.buildQuery(data);

    expect(query).toEqual(expected);
  });

  test('column add alias and escaped correctly', () => {
    const data = _.cloneDeep(testData1);

    data.columns[0].column_alias = 'AsD';

    const expected = 'SELECT\n' + 'amet.amet_kood AS "AsD", amet.nimetus, amet.kirjeldus\n' + 'FROM public.amet;';

    const query = queryBuilder.buildQuery(data);

    expect(query).toEqual(expected);
  });

  test('table add alias and escaped correctly', () => {
    const data = _.cloneDeep(testData1);

    data.columns[0].table_alias = 'AsD';
    data.tables[0].table_alias = 'AsD';
    const expected = 'SELECT\n' + '"AsD".amet_kood, amet.nimetus, amet.kirjeldus\n' + 'FROM public.amet AS "AsD";';

    const query = queryBuilder.buildQuery(data);

    expect(query).toEqual(expected);
  });

  test('add DISTINCT', () => {
    const data = _.cloneDeep(testData1);

    data.distinct = true;

    const query = queryBuilder.buildQuery(data);
    const expected = 'SELECT\n' + 'DISTINCT\n' + 'amet.amet_kood, amet.nimetus, amet.kirjeldus\n' + 'FROM public.amet;';

    expect(query).toEqual(expected);
  });

  test('add ORDER BY', () => {
    const data = _.cloneDeep(testData1);

    data.columns[0].column_order = true;

    let query = queryBuilder.buildQuery(data);
    let expected =
      'SELECT\n' +
      'amet.amet_kood, amet.nimetus, amet.kirjeldus\n' +
      'FROM public.amet\n' +
      'ORDER BY amet.amet_kood ASC;';

    expect(query).toEqual(expected);

    data.columns[0].column_order_dir = false;

    query = queryBuilder.buildQuery(data);
    expected =
      'SELECT\n' +
      'amet.amet_kood, amet.nimetus, amet.kirjeldus\n' +
      'FROM public.amet\n' +
      'ORDER BY amet.amet_kood DESC;';

    expect(query).toEqual(expected);

    data.columns[0].table_alias = 'qwe';

    query = queryBuilder.buildQuery(data);
    expected =
      'SELECT\n' +
      'qwe.amet_kood, amet.nimetus, amet.kirjeldus\n' +
      'FROM public.amet\n' +
      'ORDER BY qwe.amet_kood DESC;';

    expect(query).toEqual(expected);

    data.columns[0].column_alias = 'asd';

    query = queryBuilder.buildQuery(data);
    expected =
      'SELECT\n' + 'qwe.amet_kood AS asd, amet.nimetus, amet.kirjeldus\n' + 'FROM public.amet\n' + 'ORDER BY asd DESC;';

    expect(query).toEqual(expected);

    data.columns[0].display_in_query = false;

    query = queryBuilder.buildQuery(data);
    expected = 'SELECT\n' + 'amet.nimetus, amet.kirjeldus\n' + 'FROM public.amet\n' + 'ORDER BY asd DESC;';

    expect(query).toEqual(expected);
  });

  test('add DISTINCT ON', () => {
    const data = _.cloneDeep(testData1);

    data.columns[0].column_distinct_on = true;

    const query = queryBuilder.buildQuery(data);
    const expected =
      'SELECT\n' +
      'DISTINCT ON (amet.amet_kood)\n' +
      'amet.amet_kood, amet.nimetus, amet.kirjeldus\n' +
      'FROM public.amet;';

    expect(query).toEqual(expected);
  });

  test('add function', () => {
    const data = _.cloneDeep(testData1);

    data.columns[0].column_aggregate = 'SUM';

    let query = queryBuilder.buildQuery(data);
    let expected =
      'SELECT\n' +
      'SUM(amet.amet_kood), amet.nimetus, amet.kirjeldus\n' +
      'FROM public.amet\n' +
      'GROUP BY amet.nimetus, amet.kirjeldus;';

    expect(query).toEqual(expected);

    data.columns[0].column_alias = 'qew';

    query = queryBuilder.buildQuery(data);
    expected =
      'SELECT\n' +
      'SUM(amet.amet_kood) AS qew, amet.nimetus, amet.kirjeldus\n' +
      'FROM public.amet\n' +
      'GROUP BY amet.nimetus, amet.kirjeldus;';

    expect(query).toEqual(expected);
    data.columns[0].column_alias = '';
    data.columns[0].table_alias = 'asd';

    query = queryBuilder.buildQuery(data);
    expected =
      'SELECT\n' +
      'SUM(asd.amet_kood), amet.nimetus, amet.kirjeldus\n' +
      'FROM public.amet\n' +
      'GROUP BY amet.nimetus, amet.kirjeldus;';

    expect(query).toEqual(expected);

    data.columns[0].column_alias = 'qew';

    query = queryBuilder.buildQuery(data);
    expected =
      'SELECT\n' +
      'SUM(asd.amet_kood) AS qew, amet.nimetus, amet.kirjeldus\n' +
      'FROM public.amet\n' +
      'GROUP BY amet.nimetus, amet.kirjeldus;';

    expect(query).toEqual(expected);
  });

  test('add window function', () => {
    const data = _.cloneDeep(testData1);
    data.columns[0].is_window_function = true;
    data.columns[0].window_function_name = 'ROW_NUMBER';
    data.columns[0].window_partition_by = 'amet_kood';
    data.columns[0].window_order_by = 'nimetus';

    const query = queryBuilder.buildQuery({ data, queries: [] });
    const expected =
      'SELECT\n' +
      'ROW_NUMBER() OVER (PARTITION BY amet_kood ORDER BY nimetus) AS row_number_result, amet.nimetus, amet.kirjeldus\n' +
      'FROM public.amet;';

    expect(query).toEqual(expected);
  });

  test('appends window framing clauses', () => {
    const data = _.cloneDeep(testData1);
    data.columns[0].is_window_function = true;
    data.columns[0].window_function_name = 'SUM';
    data.columns[0].window_function_arguments = 'amet.amet_kood';
    data.columns[0].window_order_by = 'amet.nimetus';
    data.columns[0].window_frame = 'RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW';

    const query = queryBuilder.buildQuery({ data, queries: [] });

    expect(query).toContain(
      'SUM(amet.amet_kood) OVER (ORDER BY amet.nimetus RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW)',
    );
  });

  test('add GROUP BY', () => {
    const data = _.cloneDeep(testData1);

    data.columns[0].column_group_by = true;

    let query = queryBuilder.buildQuery(data);
    let expected =
      'SELECT\n' + 'amet.amet_kood, amet.nimetus, amet.kirjeldus\n' + 'FROM public.amet\n' + 'GROUP BY amet.amet_kood;';

    expect(query).toEqual(expected);

    data.columns[0].column_alias = 'asd';

    query = queryBuilder.buildQuery(data);
    expected =
      'SELECT\n' + 'amet.amet_kood AS asd, amet.nimetus, amet.kirjeldus\n' + 'FROM public.amet\n' + 'GROUP BY asd;';

    expect(query).toEqual(expected);

    data.columns[0].table_alias = 'qwe';

    query = queryBuilder.buildQuery(data);
    expected =
      'SELECT\n' + 'qwe.amet_kood AS asd, amet.nimetus, amet.kirjeldus\n' + 'FROM public.amet\n' + 'GROUP BY asd;';

    expect(query).toEqual(expected);
  });

  test('add filter', () => {
    const data = _.cloneDeep(testData1);

    data.columns[0].column_filter = ':c > 3';

    let query = queryBuilder.buildQuery(data);

    let expected =
      'SELECT\n' +
      'amet.amet_kood, amet.nimetus, amet.kirjeldus\n' +
      'FROM public.amet\n' +
      'WHERE (amet.amet_kood > 3);';

    expect(query).toEqual(expected);

    data.columns[0].table_alias = 'asd';

    query = queryBuilder.buildQuery(data);

    expected =
      'SELECT\n' +
      'asd.amet_kood, amet.nimetus, amet.kirjeldus\n' +
      'FROM public.amet\n' +
      'WHERE (asd.amet_kood > 3);';

    expect(query).toEqual(expected);

    data.columns[0].column_alias = 'qwe';

    query = queryBuilder.buildQuery(data);

    expected =
      'SELECT\n' +
      'asd.amet_kood AS qwe, amet.nimetus, amet.kirjeldus\n' +
      'FROM public.amet\n' +
      'WHERE (asd.amet_kood > 3);';

    expect(query).toEqual(expected);
  });

  test('preserves multi-character comparison operators in imported criteria', () => {
    const data = createValidQueryData();
    data.columns[0].column_conditions = ['>= 5'];

    const query = queryBuilder.buildQuery({ data, queries: [] });

    expect(query).toContain('WHERE (amet.amet_kood >= 5);');
  });

  test('add join', () => {
    const data = _.cloneDeep(testData2);

    let query = queryBuilder.buildQuery(data);

    let expected =
      'SELECT\n' +
      'isik.isik_id, isik.riik_kood\n' +
      'FROM public.isik\n' +
      'INNER JOIN public.isiku_seisundi_liik ON (isiku_seisundi_liik.isiku_seisundi_liik_kood = isik.isiku_seisundi_liik_kood);';

    expect(query).toEqual(expected);

    data.joins[0].main_table.table_alias = 'asd';

    query = queryBuilder.buildQuery(data);

    expected =
      'SELECT\n' +
      'isik.isik_id, isik.riik_kood\n' +
      'FROM public.isik\n' +
      'INNER JOIN public.isiku_seisundi_liik AS asd ON (asd.isiku_seisundi_liik_kood = isik.isiku_seisundi_liik_kood);';

    expect(query).toEqual(expected);

    data.joins[0].conditions[0].secondary_table.table_alias = 'qwe';

    query = queryBuilder.buildQuery(data);

    expected =
      'SELECT\n' +
      'isik.isik_id, isik.riik_kood\n' +
      'FROM public.isik\n' +
      'INNER JOIN public.isiku_seisundi_liik AS asd ON (asd.isiku_seisundi_liik_kood = qwe.isiku_seisundi_liik_kood);';

    expect(query).toEqual(expected);

    data.joins[0].type = 'right';

    query = queryBuilder.buildQuery(data);

    expected =
      'SELECT\n' +
      'isik.isik_id, isik.riik_kood\n' +
      'FROM public.isik\n' +
      'RIGHT JOIN public.isiku_seisundi_liik AS asd ON (asd.isiku_seisundi_liik_kood = qwe.isiku_seisundi_liik_kood);';

    expect(query).toEqual(expected);

    data.joins[0].type = 'left';

    query = queryBuilder.buildQuery(data);

    expected =
      'SELECT\n' +
      'isik.isik_id, isik.riik_kood\n' +
      'FROM public.isik\n' +
      'LEFT JOIN public.isiku_seisundi_liik AS asd ON (asd.isiku_seisundi_liik_kood = qwe.isiku_seisundi_liik_kood);';

    expect(query).toEqual(expected);

    data.joins[0].type = 'outer';

    query = queryBuilder.buildQuery(data);

    expected =
      'SELECT\n' +
      'isik.isik_id, isik.riik_kood\n' +
      'FROM public.isik\n' +
      'FULL OUTER JOIN public.isiku_seisundi_liik AS asd ON (asd.isiku_seisundi_liik_kood = qwe.isiku_seisundi_liik_kood);';

    expect(query).toEqual(expected);

    data.joins[0].type = 'cross';

    query = queryBuilder.buildQuery(data);

    expected =
      'SELECT\n' +
      'isik.isik_id, isik.riik_kood\n' +
      'FROM public.isik\n' +
      'CROSS JOIN public.isiku_seisundi_liik AS asd ON (asd.isiku_seisundi_liik_kood = qwe.isiku_seisundi_liik_kood);';

    expect(query).toEqual(expected);

    data.joins[0].type = 'badInput';

    query = queryBuilder.buildQuery(data);

    expected = 'SELECT\n' + 'isik.isik_id, isik.riik_kood\n' + 'FROM public.isik;';

    expect(query).toEqual(expected);
  });

  test('join not completed', () => {
    const data = _.cloneDeep(testData3);

    const query = queryBuilder.buildQuery(data);

    const expected = 'SELECT\n' + 'isik.isik_id, isik.riik_kood\n' + 'FROM public.isik;';

    expect(query).toEqual(expected);
  });

  test('query with 2 filters joined by OR', () => {
    const data = _.cloneDeep(testData1);

    data.columns[0].column_filter = ':c > 1';
    data.columns[0].column_filter_operand = 'OR';
    data.columns[1].column_filter = ':c > 2';

    const query = queryBuilder.buildQuery(data);

    const expected =
      'SELECT\n' +
      'amet.amet_kood, amet.nimetus, amet.kirjeldus\n' +
      'FROM public.amet\n' +
      'WHERE (amet.amet_kood > 1 OR amet.nimetus > 2);';

    expect(query).toEqual(expected);
  });

  test('do not add filter operand to last column', () => {
    const data = _.cloneDeep(testData1);

    data.columns[0].column_filter = ':c > 1';
    data.columns[0].column_filter_operand = 'OR';
    data.columns[1].column_filter = ':c > 2';
    data.columns[1].column_filter_operand = 'AND';
    data.columns[2].column_filter = ':c > 3';
    data.columns[1].column_filter_operand = 'AND NOT';
    data.columns[2].column_filter = ':c > 4';
    data.columns[2].column_filter_operand = 'NOT ADDED';

    const query = queryBuilder.buildQuery(data);

    const expected =
      'SELECT\n' +
      'amet.amet_kood, amet.nimetus, amet.kirjeldus\n' +
      'FROM public.amet\n' +
      'WHERE (amet.amet_kood > 1 OR amet.nimetus > 2 AND NOT amet.kirjeldus > 4);';

    expect(query).toEqual(expected);
  });

  test('query with 2 filters joined by AND and second query having linked subquery', () => {
    const data = _.cloneDeep(testData1);

    data.columns[0].column_filter = ':c > 1';
    data.columns[0].column_filter_operand = 'AND';
    data.columns[1].column_filter = ':c IN';
    data.columns[1].subquerySql = 'SELECT\n' + 'isik.isik_id, isik.riik_kood\n' + 'FROM public.isik;';

    const query = queryBuilder.buildQuery(data);

    const expected =
      'SELECT\n' +
      'amet.amet_kood, amet.nimetus, amet.kirjeldus\n' +
      'FROM public.amet\n' +
      'WHERE (amet.amet_kood > 1 AND amet.nimetus IN (SELECT\n' +
      'isik.isik_id, isik.riik_kood\n' +
      'FROM public.isik));';

    expect(query).toEqual(expected);
  });

  test('query with 2 filters one WHERE and one HAVING', () => {
    const data = _.cloneDeep(testData1);

    data.columns[0].column_filter = ':c > 1';
    data.columns[1].column_filter = ':c > 2';
    data.columns[1].column_group_by = true;
    data.columns[1].filter_as_having = true;

    const query = queryBuilder.buildQuery(data);

    const expected =
      'SELECT\n' +
      'amet.amet_kood, amet.nimetus, amet.kirjeldus\n' +
      'FROM public.amet\n' +
      'WHERE (amet.amet_kood > 1)\n' +
      'GROUP BY amet.nimetus\n' +
      'HAVING (amet.nimetus > 2);';

    expect(query).toEqual(expected);
  });

  test('query using aggregate function and having', () => {
    const data = _.cloneDeep(testData1);

    data.columns[0].column_filter = ':c > 1';
    data.columns[0].column_aggregate = 'COUNT';
    data.columns[0].filter_as_having = true;

    const query = queryBuilder.buildQuery(data);

    const expected =
      'SELECT\n' +
      'COUNT(amet.amet_kood), amet.nimetus, amet.kirjeldus\n' +
      'FROM public.amet\n' +
      'GROUP BY amet.nimetus, amet.kirjeldus\n' +
      'HAVING (COUNT(amet.amet_kood) > 1);';

    expect(query).toEqual(expected);
  });

  test('query with 2 filters, using aggregate function and having', () => {
    const data = _.cloneDeep(testData1);

    data.columns[0].column_filter = ':c > 1';
    data.columns[0].column_aggregate = 'COUNT';
    data.columns[0].filter_as_having = true;
    data.columns[0].column_filter_operand = 'AND NOT';
    data.columns[1].column_filter = ':c > 2';
    data.columns[1].column_aggregate = 'AVG';
    data.columns[1].filter_as_having = true;

    const query = queryBuilder.buildQuery(data);

    const expected =
      'SELECT\n' +
      'COUNT(amet.amet_kood), AVG(amet.nimetus), amet.kirjeldus\n' +
      'FROM public.amet\n' +
      'GROUP BY amet.kirjeldus\n' +
      'HAVING (COUNT(amet.amet_kood) > 1 AND NOT AVG(amet.nimetus) > 2);';

    expect(query).toEqual(expected);
  });

  test('query using subquery as filter', () => {
    const data = _.cloneDeep(testData1);

    data.columns[0].column_filter = ':c > 1';
    data.columns[0].column_filter_operand = 'AND';
    data.columns[0].subquerySql = 'SELECT\n' + 'tableX\n' + 'FROM columnY;';

    const query = queryBuilder.buildQuery(data);

    const expected =
      'SELECT\n' +
      'amet.amet_kood, amet.nimetus, amet.kirjeldus\n' +
      'FROM public.amet\n' +
      'WHERE (amet.amet_kood > 1 (SELECT\n' +
      'tableX\n' +
      'FROM columnY));';

    expect(query).toEqual(expected);
  });

  test('query using 2 subquery filters', () => {
    const data = _.cloneDeep(testData1);

    data.columns[0].column_filter = ':c > 1';
    data.columns[0].column_filter_operand = 'AND';
    data.columns[0].subquerySql = 'SELECT\n' + 'tableX\n' + 'FROM columnY;';
    data.columns[1].column_filter = ':c > 2';
    data.columns[1].column_filter_operand = 'OR';
    data.columns[1].subquerySql = 'SELECT\n' + 'tableZ\n' + 'FROM columnC;';

    const query = queryBuilder.buildQuery(data);

    const expected =
      'SELECT\n' +
      'amet.amet_kood, amet.nimetus, amet.kirjeldus\n' +
      'FROM public.amet\n' +
      'WHERE (amet.amet_kood > 1 (SELECT\n' +
      'tableX\n' +
      'FROM columnY) AND amet.nimetus > 2 (SELECT\n' +
      'tableZ\n' +
      'FROM columnC));';

    expect(query).toEqual(expected);
  });

  test('leading AND, OR operators should be removed', () => {
    const data = _.cloneDeep(testData1);

    data.columns[0].column_filter = ':c > 1 AND';
    data.columns[1].column_filter = ':c > 2 OR';

    const query = queryBuilder.buildQuery(data);

    const expected =
      'SELECT\n' +
      'amet.amet_kood, amet.nimetus, amet.kirjeldus\n' +
      'FROM public.amet\n' +
      'WHERE (amet.amet_kood > 1 AND amet.nimetus > 2);';

    expect(query).toEqual(expected);
  });

  test('leading AND NOT, OR NOT operators should be removed', () => {
    const data = _.cloneDeep(testData1);

    data.columns[0].column_filter = ':c > 1 AND NOT';
    data.columns[1].column_filter = ':c > 2 OR NOT';

    const query = queryBuilder.buildQuery(data);

    const expected =
      'SELECT\n' +
      'amet.amet_kood, amet.nimetus, amet.kirjeldus\n' +
      'FROM public.amet\n' +
      'WHERE (amet.amet_kood > 1 AND NOT amet.nimetus > 2);';

    expect(query).toEqual(expected);
  });

  test('query not displayed but using aggregate function', () => {
    const data = _.cloneDeep(testData1);

    data.columns[0].display_in_query = false;
    data.columns[0].column_aggregate = 'COUNT';

    const query = queryBuilder.buildQuery(data);

    const expected =
      'SELECT\n' + 'amet.nimetus, amet.kirjeldus\n' + 'FROM public.amet\n' + 'GROUP BY amet.nimetus, amet.kirjeldus;';

    expect(query).toEqual(expected);
  });

  test('query not displayed but using aggregate function and alias', () => {
    const data = _.cloneDeep(testData1);

    data.columns[0].display_in_query = false;
    data.columns[0].column_alias = 'test';
    data.columns[0].column_aggregate = 'AVG';

    const query = queryBuilder.buildQuery(data);

    const expected =
      'SELECT\n' + 'amet.nimetus, amet.kirjeldus\n' + 'FROM public.amet\n' + 'GROUP BY amet.nimetus, amet.kirjeldus;';

    expect(query).toEqual(expected);
  });

  test('build set query', () => {
    const data = _.cloneDeep(testData4);

    let query = queryBuilder.buildQuery(data);

    let expected =
      'SELECT\n' +
      'isik.isik_id, isik.riik_kood\n' +
      'FROM public.isik\n' +
      'UNION\n' +
      'SELECT\n' +
      '*\n' +
      'FROM public.hotell;';

    expect(query).toEqual(expected);

    data.sets[0].type = 'unionall';

    query = queryBuilder.buildQuery(data);

    expected =
      'SELECT\n' +
      'isik.isik_id, isik.riik_kood\n' +
      'FROM public.isik\n' +
      'UNION ALL\n' +
      'SELECT\n' +
      '*\n' +
      'FROM public.hotell;';

    expect(query).toEqual(expected);

    data.sets[0].type = 'intersect';

    query = queryBuilder.buildQuery(data);

    expected =
      'SELECT\n' +
      'isik.isik_id, isik.riik_kood\n' +
      'FROM public.isik\n' +
      'INTERSECT\n' +
      'SELECT\n' +
      '*\n' +
      'FROM public.hotell;';

    expect(query).toEqual(expected);

    data.sets[0].type = 'except';

    query = queryBuilder.buildQuery(data);

    expected =
      'SELECT\n' +
      'isik.isik_id, isik.riik_kood\n' +
      'FROM public.isik\n' +
      'EXCEPT\n' +
      'SELECT\n' +
      '*\n' +
      'FROM public.hotell;';

    expect(query).toEqual(expected);

    data.sets[0].type = 'invalid';

    query = queryBuilder.buildQuery(data);

    expected = 'SELECT\n' + 'isik.isik_id, isik.riik_kood\n' + 'FROM public.isik;';

    expect(query).toEqual(expected);
  });

  test('add LIMIT', () => {
    const data = _.cloneDeep(testData1);
    data.limit = true;
    data.limitValue = 10;

    const query = queryBuilder.buildQuery(data);

    const expected =
      'SELECT\n' +
      'amet.amet_kood, amet.nimetus, amet.kirjeldus\n' +
      'FROM public.amet\n' +
      'FETCH FIRST 10 ROWS ONLY;';

    expect(query).toEqual(expected);
  });

  test('adds CTEs before the main query and removes the inner semicolon', () => {
    const cteQuery = createValidQueryData();
    const data = createValidQueryData();
    data.ctes = [{ id: 'cte_1', name: 'base_query', query: cteQuery }];

    const query = queryBuilder.buildQuery({ data, queries: [] });

    expect(query).toBe(
      'WITH base_query AS (\n' +
        '  SELECT\n' +
        '  amet.amet_kood, amet.nimetus, amet.kirjeldus\n' +
        '  FROM public.amet\n' +
        ')\n' +
        'SELECT\n' +
        'amet.amet_kood, amet.nimetus, amet.kirjeldus\n' +
        'FROM public.amet;',
    );
  });

  test('skips CTEs without query tables when generating the WITH clause', () => {
    const data = createValidQueryData();
    data.ctes = [
      {
        id: 'cte_empty',
        name: 'empty_cte',
        query: { ...createValidQueryData(), tables: [], columns: [] },
      },
      {
        id: 'cte_valid',
        name: 'valid_cte',
        query: createValidQueryData(),
      },
    ];

    const sql = queryBuilder.buildQuery({ data, queries: [] });

    expect(sql).toContain('valid_cte AS (');
    expect(sql).not.toContain('empty_cte');
  });

  test('builds the active CTE from the canvas and the outer query from the main backup', () => {
    const mainQuery = createValidQueryData();
    const activeCteWorkspace = createValidQueryData();
    activeCteWorkspace.tables[0].table_name = 'cities';
    activeCteWorkspace.columns.forEach((column) => {
      column.table_name = 'cities';
    });

    const data = {
      ...activeCteWorkspace,
      activeTab: 'cte_1',
      mainQueryBackup: mainQuery,
      ctes: [
        {
          id: 'cte_1',
          name: 'suured_linnad',
          query: {
            ...createValidQueryData(),
            columns: [],
            tables: [],
          },
        },
      ],
    };

    const query = queryBuilder.buildQuery({ data, queries: [] });

    expect(query).toContain(
      'WITH suured_linnad AS (\n' +
        '  SELECT\n' +
        '  cities.amet_kood, cities.nimetus, cities.kirjeldus\n' +
        '  FROM public.cities\n' +
        ')',
    );
    expect(query).toContain('SELECT\n' + 'amet.amet_kood, amet.nimetus, amet.kirjeldus\n' + 'FROM public.amet;');
    expect(query).not.toContain('suured_linnad AS (\n  SELECT\n)');
  });

  test('builds only the active CTE inner SELECT for its SQL preview', () => {
    const activeCteWorkspace = createValidQueryData();
    activeCteWorkspace.tables[0].table_name = 'cities';
    activeCteWorkspace.columns.forEach((column) => {
      column.table_name = 'cities';
    });
    const data = {
      ...activeCteWorkspace,
      activeTab: 'cte_1',
      mainQueryBackup: createValidQueryData(),
      ctes: [{ id: 'cte_1', name: 'suured_linnad', query: createValidQueryData() }],
    };

    const sql = queryBuilder.buildActiveQuerySql(data, []);

    expect(sql).toContain('FROM public.cities;');
    expect(sql).not.toContain('WITH');
    expect(sql).not.toContain('suured_linnad AS');
  });

  test('includes preceding CTE definitions when previewing a chained CTE', () => {
    const activeCteWorkspace = createValidQueryData();
    const mainQueryBackup = createValidQueryData();
    mainQueryBackup.tables[0].table_name = 'main_only';
    mainQueryBackup.columns.forEach((column) => {
      column.table_name = 'main_only';
    });
    activeCteWorkspace.tables[0].table_name = 'suured_linnad';
    activeCteWorkspace.tables[0].table_schema = '';
    activeCteWorkspace.tables[0].table_type = 'CTE';
    activeCteWorkspace.columns.forEach((column) => {
      column.table_name = 'suured_linnad';
      column.table_schema = '';
    });

    const data = {
      ...activeCteWorkspace,
      activeTab: 'cte_2',
      mainQueryBackup,
      ctes: [
        { id: 'cte_1', name: 'suured_linnad', query: createValidQueryData() },
        { id: 'cte_2', name: 'linnade_kokkuvote', query: createValidQueryData() },
        { id: 'cte_3', name: 'hilisem_vahetulemus', query: createValidQueryData() },
      ],
    };

    const sql = queryBuilder.buildCtePreviewSql(data, []);

    expect(sql).toContain('WITH suured_linnad AS (');
    expect(sql).toContain('FROM suured_linnad');
    expect(sql).not.toContain('linnade_kokkuvote AS');
    expect(sql).not.toContain('hilisem_vahetulemus AS');
    expect(sql).not.toContain('main_only');
  });

  test('uses a CTE table as an unqualified FROM source', () => {
    const data = createValidQueryData();
    data.tables[0].table_name = 'suured_linnad';
    data.tables[0].table_schema = '';
    data.tables[0].table_type = 'CTE';
    data.columns.forEach((column) => {
      column.table_name = 'suured_linnad';
      column.table_schema = '';
    });
    data.ctes = [{ id: 'cte_1', name: 'suured_linnad', query: createValidQueryData() }];

    const query = queryBuilder.buildQuery({ data, queries: [] });

    expect(query).toContain('FROM suured_linnad;');
    expect(query).not.toContain('FROM .suured_linnad;');
  });

  test.each([false, true])('uses an unqualified CTE reference in joins (drag-and-drop: %s)', (isDragAndDrop) => {
    const data = _.cloneDeep(testData2);
    data.columns = data.columns.map((column) => createEmptyColumn(column));
    data.isDragAndDrop = isDragAndDrop;
    data.joins[0].main_table = {
      ...data.joins[0].main_table,
      table_name: 'suurriigid',
      table_schema: '',
      table_type: 'CTE',
    };
    data.joins[0].conditions[0].main_table = data.joins[0].main_table;

    const query = queryBuilder.buildQuery({ data, queries: [] });

    expect(query).toContain('INNER JOIN suurriigid');
    expect(query).not.toContain('INNER JOIN .suurriigid');
  });

  test('builds nested CTEs recursively', () => {
    const innerQuery = createValidQueryData();
    const cteQuery = createValidQueryData();
    cteQuery.ctes = [{ id: 'cte_2', name: 'inner_query', query: innerQuery }];
    const data = createValidQueryData();
    data.ctes = [{ id: 'cte_1', name: 'outer_query', query: cteQuery }];

    const query = queryBuilder.buildQuery({ data, queries: [] });

    expect(query).toContain(
      'WITH outer_query AS (\n' +
        '  WITH inner_query AS (\n' +
        '    SELECT\n' +
        '    amet.amet_kood, amet.nimetus, amet.kirjeldus\n' +
        '    FROM public.amet\n' +
        '  )\n' +
        '  SELECT\n' +
        '  amet.amet_kood, amet.nimetus, amet.kirjeldus',
    );
  });
});
