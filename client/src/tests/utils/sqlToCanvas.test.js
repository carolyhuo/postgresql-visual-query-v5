import { Parser } from 'node-sql-parser';
import { INITIAL_STATE } from '../../reducers/queryReducer';
import { mapSqlAstToQueryState, normalizeSqlForCanvas } from '../../utils/sqlToCanvas';
import { buildQuery } from '../../utils/queryBuilder';
import { prepareCanvasImport } from '../../utils/prepareCanvasImport';
import { validateSql } from '../../utils/validateQuery';
import { parseCanvasSql } from '../../utils/canvasSqlParser';

describe('mapSqlAstToQueryState', () => {
  test('maps SELECT tables, joins, CTE subqueries, and window function settings', () => {
    const sql = `
      WITH city_summary AS (
        SELECT city.countrycode, SUM(city.population) AS large_cities_population
        FROM public.city
      )
      SELECT country.continent,
        DENSE_RANK() OVER (
          PARTITION BY country.continent
          ORDER BY city_summary.large_cities_population DESC
        ) AS continent_rank
      FROM public.country
      INNER JOIN city_summary ON country.code = city_summary.countrycode
    `;
    const metadata = {
      tables: [
        { table_name: 'city', table_schema: 'public', table_type: 'BASE TABLE' },
        { table_name: 'country', table_schema: 'public', table_type: 'BASE TABLE' },
      ],
      columns: [
        {
          table_name: 'city',
          table_schema: 'public',
          column_name: 'countrycode',
          data_type: 'text',
          ordinal_position: 1,
        },
        {
          table_name: 'city',
          table_schema: 'public',
          column_name: 'population',
          data_type: 'integer',
          ordinal_position: 2,
        },
        {
          table_name: 'country',
          table_schema: 'public',
          column_name: 'continent',
          data_type: 'text',
          ordinal_position: 1,
        },
        { table_name: 'country', table_schema: 'public', column_name: 'code', data_type: 'text', ordinal_position: 2 },
      ],
      constraints: [],
    };

    const query = mapSqlAstToQueryState(new Parser().astify(sql, { database: 'Postgresql' }), INITIAL_STATE, metadata);

    expect(query.tables.map((table) => [table.table_name, table.table_type])).toEqual([
      ['country', 'BASE TABLE'],
      ['city_summary', 'CTE'],
    ]);
    expect(query.columns.map(({ column_alias }) => column_alias)).toEqual(['', 'continent_rank']);
    expect(query.joins).toHaveLength(1);
    expect(query.joins[0].conditions[0]).toMatchObject({
      main_column: 'code',
      secondary_column: 'countrycode',
    });
    expect(query.ctes).toHaveLength(1);
    expect(query.ctes[0].query.columns[1]).toMatchObject({
      column_name: 'population',
      column_aggregate: 'SUM',
      column_alias: 'large_cities_population',
    });
    expect(query.columns[1]).toMatchObject({
      is_window_function: true,
      window_function_name: 'DENSE_RANK',
      window_partition_by: '"country"."continent"',
      window_order_by: '"city_summary"."large_cities_population" DESC',
    });
  });

  test('round-trips multiple window order keys without conflating the final query sort', () => {
    const sql = `SELECT
      RANK() OVER (ORDER BY population DESC NULLS FIRST, id ASC) AS rank_value,
      DENSE_RANK() OVER (ORDER BY population ASC NULLS LAST, id DESC) AS dense_rank_value,
      population,
      id
    FROM public.city
    ORDER BY id DESC NULLS FIRST`;
    const query = mapSqlAstToQueryState(parseCanvasSql(sql), INITIAL_STATE, {
      tables: [],
      columns: [],
      constraints: [],
    });
    const rank = query.columns.find((column) => column.column_alias === 'rank_value');
    const denseRank = query.columns.find((column) => column.column_alias === 'dense_rank_value');
    const generatedSql = buildQuery({ data: query, queries: [] });
    const regenerated = mapSqlAstToQueryState(
      new Parser().astify(generatedSql, { database: 'Postgresql' }),
      INITIAL_STATE,
      { tables: [], columns: [], constraints: [] },
    );

    expect(rank).toMatchObject({
      window_function_name: 'RANK',
      window_order_by: '"city"."population" DESC NULLS FIRST, "city"."id" ASC',
    });
    expect(denseRank).toMatchObject({
      window_function_name: 'DENSE_RANK',
      window_order_by: '"city"."population" ASC NULLS LAST, "city"."id" DESC',
    });
    expect(generatedSql).toContain('RANK() OVER (ORDER BY "city"."population" DESC NULLS FIRST, "city"."id" ASC)');
    expect(generatedSql).toContain('DENSE_RANK() OVER (ORDER BY "city"."population" ASC NULLS LAST, "city"."id" DESC)');
    expect(generatedSql).toMatch(/\nORDER BY city\.id DESC NULLS FIRST;/);
    expect(regenerated.columns.find((column) => column.column_alias === 'rank_value'))
      .toMatchObject({ window_function_name: 'RANK' });
    expect(regenerated.columns.find((column) => column.column_alias === 'dense_rank_value'))
      .toMatchObject({ window_function_name: 'DENSE_RANK' });
  });

  test('preserves arguments for LAG and LEAD window functions in main queries and CTEs', () => {
    const metadata = {
      tables: [{ table_name: 'city', table_schema: 'public', table_type: 'BASE TABLE' }],
      columns: [
        {
          table_name: 'city',
          table_schema: 'public',
          column_name: 'population',
          data_type: 'integer',
          ordinal_position: 1,
        },
      ],
      constraints: [],
    };
    const sql = `
      WITH city_lags AS (
        SELECT LAG(population) OVER (ORDER BY population) AS previous_population
        FROM public.city
      )
      SELECT LEAD(population) OVER (ORDER BY population) AS next_population
      FROM public.city
    `;
    const query = mapSqlAstToQueryState(new Parser().astify(sql, { database: 'Postgresql' }), INITIAL_STATE, metadata);
    const generatedSql = buildQuery({ data: query, queries: [] });

    expect(query.columns[0]).toMatchObject({
      window_function_name: 'LEAD',
      window_function_arguments: '"city"."population"',
    });
    expect(query.ctes[0].query.columns[0]).toMatchObject({
      window_function_name: 'LAG',
      window_function_arguments: '"city"."population"',
    });
    expect(generatedSql).toContain('LEAD("city"."population") OVER');
    expect(generatedSql).toContain('LAG("city"."population") OVER');
    expect(generatedSql).not.toContain('LAG()');
    expect(generatedSql).not.toContain('LEAD()');
  });

  test('preserves population beside three-argument LAG and its window settings through regeneration', () => {
    const sql = `SELECT population,
  LAG(population, 1, 0) OVER (
    PARTITION BY countrycode ORDER BY population DESC NULLS LAST
    ROWS BETWEEN 2 PRECEDING AND CURRENT ROW
  ) AS previous_population
FROM public.city`;
    const metadata = {
      tables: [{ table_name: 'city', table_schema: 'public', table_type: 'BASE TABLE' }],
      columns: [
        { table_name: 'city', table_schema: 'public', column_name: 'population', data_type: 'integer', ordinal_position: 1 },
        { table_name: 'city', table_schema: 'public', column_name: 'countrycode', data_type: 'text', ordinal_position: 2 },
      ],
      constraints: [],
    };
    const imported = mapSqlAstToQueryState(parseCanvasSql(sql), INITIAL_STATE, metadata);
    const generatedSql = buildQuery({ data: imported, queries: [] });
    const regenerated = mapSqlAstToQueryState(parseCanvasSql(generatedSql), INITIAL_STATE, metadata);
    const populationColumn = regenerated.columns.find((column) => column.column_name_original === 'population');
    const lagColumn = regenerated.columns.find((column) => column.column_alias === 'previous_population');

    expect(imported.columns).toHaveLength(2);
    expect(generatedSql).toMatch(/SELECT\s+city\.population,/);
    expect(generatedSql).toContain('LAG("city"."population", 1, 0) OVER');
    expect(populationColumn).toMatchObject({ is_window_function: false, display_in_query: true });
    expect(lagColumn).toMatchObject({
      is_window_function: true,
      window_function_name: 'LAG',
      window_function_arguments: '"city"."population", 1, 0',
      window_partition_by: '"city"."countrycode"',
      window_order_by: '"city"."population" DESC NULLS LAST',
      window_frame: 'ROWS BETWEEN 2 PRECEDING AND CURRENT ROW',
      column_alias: 'previous_population',
      display_in_query: true,
    });
  });

  test('imports IN and NOT IN value lists in WHERE conditions', () => {
    const metadata = {
      tables: [{ table_name: 'city', table_schema: 'public', table_type: 'BASE TABLE' }],
      columns: [{ table_name: 'city', table_schema: 'public', column_name: 'countrycode', data_type: 'text' }],
      constraints: [],
    };
    const ast = new Parser().astify(
      "SELECT countrycode FROM public.city WHERE countrycode IN ('EST', 'FIN') OR countrycode NOT IN ('USA', 'CAN')",
      { database: 'Postgresql' },
    );
    const query = mapSqlAstToQueryState(ast, INITIAL_STATE, metadata);
    const generatedSql = buildQuery({ data: query, queries: [] });

    expect(query.columns[0].column_conditions).toEqual(["IN ('EST', 'FIN')", "NOT IN ('USA', 'CAN')"]);
    expect(generatedSql).toContain("city.countrycode IN ('EST', 'FIN')");
    expect(generatedSql).toContain("city.countrycode NOT IN ('USA', 'CAN')");
  });

  test('imports and builds ROWS window frames', () => {
    const sql = `
      SELECT
        SUM(population) OVER (ORDER BY population ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS rows_total,
        SUM(population) OVER (ORDER BY population ROWS BETWEEN 5 PRECEDING AND CURRENT ROW) AS rows_window,
        SUM(population) OVER (ORDER BY population RANGE BETWEEN 1 PRECEDING AND CURRENT ROW) AS range_window,
        SUM(population) OVER (ORDER BY population GROUPS BETWEEN 1 PRECEDING AND CURRENT ROW) AS groups_window
      FROM public.city
    `;
    const query = mapSqlAstToQueryState(parseCanvasSql(sql), INITIAL_STATE, {
      tables: [],
      columns: [],
      constraints: [],
    });
    const generatedSql = buildQuery({ data: query, queries: [] });

    expect(query.columns.map((column) => column.window_frame)).toEqual([
      'ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW',
      'ROWS BETWEEN 5 PRECEDING AND CURRENT ROW',
      'RANGE BETWEEN 1 PRECEDING AND CURRENT ROW',
      'GROUPS BETWEEN 1 PRECEDING AND CURRENT ROW',
    ]);
    expect(generatedSql).toContain('ORDER BY "city"."population" ASC ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW');
    expect(generatedSql).toContain('ORDER BY "city"."population" ASC ROWS BETWEEN 5 PRECEDING AND CURRENT ROW');
    expect(generatedSql).toContain('ORDER BY "city"."population" ASC RANGE BETWEEN 1 PRECEDING AND CURRENT ROW');
    expect(generatedSql).toContain('ORDER BY "city"."population" ASC GROUPS BETWEEN 1 PRECEDING AND CURRENT ROW');
    expect(validateSql(generatedSql, 'select')).toBe(true);
  });

  test('imports FETCH FIRST queries and preserves the row limit', () => {
    const sql = `SELECT
DISTINCT
RANK() OVER (PARTITION BY "city"."countrycode" ORDER BY "city"."population" DESC) AS rank_result,
ROW_NUMBER() OVER (PARTITION BY "city"."population") AS row_number_result
FROM public.city
FETCH FIRST 50 ROWS ONLY;`;
    const ast = new Parser().astify(normalizeSqlForCanvas(sql), { database: 'Postgresql' });
    const query = mapSqlAstToQueryState(ast, INITIAL_STATE, { tables: [], columns: [], constraints: [] });

    expect(query.limit).toBe(true);
    expect(query.limitValue).toBe(50);
    expect(query.distinct).toBe(true);
    expect(buildQuery({ data: query, queries: [] })).toContain('FETCH FIRST 50 ROWS ONLY;');
  });

  test('rejects unsupported FETCH WITH TIES rather than dropping its semantics', () => {
    expect(() => normalizeSqlForCanvas('SELECT name FROM city FETCH FIRST 5 ROWS WITH TIES')).toThrow(
      'FETCH clauses other than FETCH FIRST/NEXT ... ROWS ONLY are not supported for canvas import.',
    );
  });

  test('rejects unsupported statements instead of replacing the canvas', () => {
    const ast = new Parser().astify('CREATE TABLE example (id INT)', { database: 'Postgresql' });

    expect(() => mapSqlAstToQueryState(ast, INITIAL_STATE, { tables: [], columns: [], constraints: [] })).toThrow(
      'This SQL statement has no visual workspace.',
    );
  });

  test('maps WHERE criteria onto the matching selected column', () => {
    const metadata = {
      tables: [{ table_name: 'city', table_schema: 'public', table_type: 'BASE TABLE' }],
      columns: [
        {
          table_name: 'city',
          table_schema: 'public',
          column_name: 'population',
          data_type: 'integer',
          ordinal_position: 1,
        },
      ],
      constraints: [],
    };
    const ast = new Parser().astify('SELECT population FROM public.city WHERE population > 2000000', {
      database: 'Postgresql',
    });

    const query = mapSqlAstToQueryState(ast, INITIAL_STATE, metadata);

    expect(query.columns[0].column_conditions[0]).toBe('> 2000000');
  });

  test('preserves DISTINCT ON, ordering, offset, and boolean filter logic', () => {
    const metadata = {
      tables: [{ table_name: 'city', table_schema: 'public', table_type: 'BASE TABLE' }],
      columns: [
        { table_name: 'city', table_schema: 'public', column_name: 'name', data_type: 'text', ordinal_position: 1 },
        {
          table_name: 'city',
          table_schema: 'public',
          column_name: 'population',
          data_type: 'integer',
          ordinal_position: 2,
        },
      ],
      constraints: [],
    };
    const ast = new Parser().astify(
      "SELECT DISTINCT ON (name) name, population FROM public.city WHERE population > 100 OR name = 'Tallinn' ORDER BY name DESC, population ASC LIMIT 10 OFFSET 4",
      { database: 'Postgresql' },
    );
    const query = mapSqlAstToQueryState(ast, INITIAL_STATE, metadata);
    const name = query.columns.find((column) => column.column_name === 'name');
    const population = query.columns.find((column) => column.column_name === 'population');
    const generatedSql = buildQuery({ data: query, queries: [] });

    expect(query.distinct).toBe(true);
    expect(query.limit).toBe(true);
    expect(query.limitValue).toBe(10);
    expect(query.offset).toBe(4);
    expect(name).toMatchObject({
      column_distinct_on: true,
      column_order: true,
      column_order_dir: false,
      column_order_nr: 1,
    });
    expect(population).toMatchObject({ column_order: true, column_order_dir: true, column_order_nr: 2 });
    expect(generatedSql).toContain('DISTINCT ON');
    expect(generatedSql).toContain("((city.population > 100) OR (city.name = 'Tallinn'))");
    expect(generatedSql).toContain('OFFSET 4');
    expect(generatedSql).toContain('FETCH FIRST 10 ROWS ONLY');
  });

  test('retains aggregate, scalar-function, arithmetic, and CASE select expressions', () => {
    const metadata = {
      tables: [{ table_name: 'city', table_schema: 'public', table_type: 'BASE TABLE' }],
      columns: [
        { table_name: 'city', table_schema: 'public', column_name: 'name', data_type: 'text', ordinal_position: 1 },
        {
          table_name: 'city',
          table_schema: 'public',
          column_name: 'population',
          data_type: 'integer',
          ordinal_position: 2,
        },
      ],
      constraints: [],
    };
    const ast = new Parser().astify(
      'SELECT COUNT(*), UPPER(name), population + 1 AS next_population, CASE WHEN population > 1 THEN 2 END AS population_case FROM public.city',
      { database: 'Postgresql' },
    );
    const query = mapSqlAstToQueryState(ast, INITIAL_STATE, metadata);
    const generatedSql = buildQuery({ data: query, queries: [] });

    expect(query.columns.map((column) => column.column_name)).toEqual([
      'COUNT(*)',
      'UPPER(name)',
      'population + 1',
      'CASE WHEN population > 1 THEN 2 END',
    ]);
    expect(generatedSql).toContain('COUNT(*)');
    expect(generatedSql).toMatch(/UPPER\((?:city\.)?name\)/);
    expect(generatedSql).toMatch(/(?:city\.)?population \+ 1 AS next_population/);
    expect(generatedSql).toMatch(/CASE WHEN (?:city\.)?population > 1 THEN 2 END AS population_case/);
  });

  test('preserves GROUP BY without aggregates', () => {
    const query = prepareCanvasImport(
      'SELECT countrycode FROM public.city GROUP BY countrycode',
      INITIAL_STATE,
      {
        tables: [{ table_name: 'city', table_schema: 'public', table_type: 'BASE TABLE' }],
        columns: [{ table_name: 'city', table_schema: 'public', column_name: 'countrycode', data_type: 'text' }],
        constraints: [],
      },
      [],
    );

    expect(query.columns[0].column_group_by).toBe(true);
    expect(query.sql).toContain('GROUP BY city.countrycode');
  });

  test('preserves DISTINCT arguments and FILTER on aggregates', () => {
    const query = prepareCanvasImport(
      `SELECT COUNT(DISTINCT countrycode)
       FILTER (WHERE (population > 10 OR countrycode = 'USA') AND population < 100) AS country_count
       FROM public.city`,
      INITIAL_STATE,
      {
        tables: [{ table_name: 'city', table_schema: 'public', table_type: 'BASE TABLE' }],
        columns: [
          { table_name: 'city', table_schema: 'public', column_name: 'countrycode', data_type: 'text' },
          { table_name: 'city', table_schema: 'public', column_name: 'population', data_type: 'integer' },
        ],
        constraints: [],
      },
      [],
    );

    expect(query.columns[0]).toMatchObject({
      column_aggregate: 'COUNT',
      column_aggregate_arguments: '"city"."countrycode"',
      column_aggregate_distinct: true,
      aggregate_filter: `(("city"."population" > 10 OR "city"."countrycode" = 'USA') AND "city"."population" < 100)`,
    });
    expect(query.sql).toContain(
      `COUNT(DISTINCT "city"."countrycode") FILTER (WHERE (("city"."population" > 10 OR "city"."countrycode" = 'USA') AND "city"."population" < 100)) AS country_count`,
    );
  });

  test('preserves CASE ELSE branches', () => {
    const query = prepareCanvasImport(
      'SELECT CASE WHEN population > 1 THEN 2 ELSE 0 END AS population_case FROM public.city',
      INITIAL_STATE,
      {
        tables: [{ table_name: 'city', table_schema: 'public', table_type: 'BASE TABLE' }],
        columns: [{ table_name: 'city', table_schema: 'public', column_name: 'population', data_type: 'integer' }],
        constraints: [],
      },
      [],
    );

    expect(query.columns[0].column_name).toBe('CASE WHEN population > 1 THEN 2 ELSE 0 END');
    expect(query.sql).toMatch(/CASE WHEN (?:city\.)?population > 1 THEN 2 ELSE 0 END AS population_case/);
  });

  test('does not qualify column names inside string literals in expressions', () => {
    const query = prepareCanvasImport(
      `SELECT json_build_object('name', name) AS item, CONCAT('name', name) AS label FROM public.city`,
      INITIAL_STATE,
      {
        tables: [{ table_name: 'city', table_schema: 'public', table_type: 'BASE TABLE' }],
        columns: [{ table_name: 'city', table_schema: 'public', column_name: 'name', data_type: 'text' }],
        constraints: [],
      },
      [],
    );

    expect(query.sql).toMatch(/json_build_object\('name', (?:city\.)?name\) AS item/);
    expect(query.sql).toMatch(/CONCAT\('name', (?:city\.)?name\) AS label/);
    expect(query.sql).not.toContain(`'city.name'`);
  });

  test('preserves OFFSET-only clauses and COUNT(*) HAVING filters', () => {
    const metadata = {
      tables: [{ table_name: 'city', table_schema: 'public', table_type: 'BASE TABLE' }],
      columns: [
        { table_name: 'city', table_schema: 'public', column_name: 'name', data_type: 'text', ordinal_position: 1 },
      ],
      constraints: [],
    };
    const ast = new Parser().astify('SELECT COUNT(*) AS total FROM public.city HAVING COUNT(*) > 2 OFFSET 3', {
      database: 'Postgresql',
    });
    const query = mapSqlAstToQueryState(ast, INITIAL_STATE, metadata);
    const generatedSql = buildQuery({ data: query, queries: [] });

    expect(query.limit).toBe(false);
    expect(query.offset).toBe(3);
    expect(generatedSql).toContain('HAVING (COUNT(*) > 2)');
    expect(generatedSql).toContain('OFFSET 3');
  });

  test.each([
    ['FULL OUTER JOIN', 'outer', 'FULL OUTER JOIN'],
    ['LEFT JOIN', 'left', 'LEFT JOIN'],
    ['RIGHT JOIN', 'right', 'RIGHT JOIN'],
  ])('preserves %s join type', (sqlJoin, stateJoin, generatedJoin) => {
    const metadata = {
      tables: [
        { table_name: 'city', table_schema: 'public', table_type: 'BASE TABLE' },
        { table_name: 'country', table_schema: 'public', table_type: 'BASE TABLE' },
      ],
      columns: [
        {
          table_name: 'city',
          table_schema: 'public',
          column_name: 'country_id',
          data_type: 'integer',
          ordinal_position: 1,
        },
        { table_name: 'country', table_schema: 'public', column_name: 'id', data_type: 'integer', ordinal_position: 1 },
      ],
      constraints: [],
    };
    const ast = new Parser().astify(
      `SELECT city.country_id FROM public.city ${sqlJoin} public.country ON city.country_id = country.id`,
      { database: 'Postgresql' },
    );
    const query = mapSqlAstToQueryState(ast, INITIAL_STATE, metadata);
    const generatedSql = buildQuery({ data: query, queries: [] });

    expect(query.joins[0].type).toBe(stateJoin);
    expect(generatedSql).toContain(generatedJoin);
  });

  test('preserves CROSS JOIN without an ON condition', () => {
    const metadata = {
      tables: [
        { table_name: 'city', table_schema: 'public', table_type: 'BASE TABLE' },
        { table_name: 'country', table_schema: 'public', table_type: 'BASE TABLE' },
      ],
      columns: [],
      constraints: [],
    };
    const ast = new Parser().astify('SELECT * FROM public.city CROSS JOIN public.country', {
      database: 'Postgresql',
    });
    const query = mapSqlAstToQueryState(ast, INITIAL_STATE, metadata);
    const generatedSql = buildQuery({ data: query, queries: [] });

    expect(query.joins[0]).toMatchObject({ type: 'cross', conditions: [] });
    expect(generatedSql).toContain('CROSS JOIN public.country');
  });

  test.each([
    ['UNION ALL', 'unionall'],
    ['INTERSECT', 'intersect'],
    ['EXCEPT', 'except'],
  ])('preserves %s set operations', (operator, stateType) => {
    const metadata = {
      tables: [
        { table_name: 'city', table_schema: 'public', table_type: 'BASE TABLE' },
        { table_name: 'country', table_schema: 'public', table_type: 'BASE TABLE' },
      ],
      columns: [
        { table_name: 'city', table_schema: 'public', column_name: 'name', data_type: 'text', ordinal_position: 1 },
        { table_name: 'country', table_schema: 'public', column_name: 'name', data_type: 'text', ordinal_position: 1 },
      ],
      constraints: [],
    };
    const ast = new Parser().astify(`SELECT name FROM public.city ${operator} SELECT name FROM public.country`, {
      database: 'Postgresql',
    });
    const query = mapSqlAstToQueryState(ast, INITIAL_STATE, metadata);
    const generatedSql = buildQuery({ data: query, queries: [] });

    expect(query.sets).toHaveLength(1);
    expect(query.sets[0]).toMatchObject({ type: stateType });
    expect(query.sets[0].query.tables[0].table_name).toBe('country');
    expect(generatedSql).toContain(`\n${operator}\n`);
    expect(generatedSql).toContain('FROM public.country');
  });

  test('maps HAVING criteria onto aggregate columns inside CTEs', () => {
    const metadata = {
      tables: [{ table_name: 'city', table_schema: 'public', table_type: 'BASE TABLE' }],
      columns: [
        {
          table_name: 'city',
          table_schema: 'public',
          column_name: 'population',
          data_type: 'integer',
          ordinal_position: 1,
        },
      ],
      constraints: [],
    };
    const ast = new Parser().astify(
      'WITH city_summary AS (SELECT SUM(population) AS total FROM public.city HAVING SUM(population) > 500000) SELECT total FROM city_summary',
      { database: 'Postgresql' },
    );

    const query = mapSqlAstToQueryState(ast, INITIAL_STATE, metadata);
    const aggregateColumn = query.ctes[0].query.columns.find((column) => column.column_aggregate === 'SUM');

    expect(aggregateColumn).toMatchObject({
      column_name: 'population',
      column_alias: 'total',
      column_conditions: ['> 500000'],
    });
  });

  test('adds WHERE-only columns to the canvas without selecting them', () => {
    const metadata = {
      tables: [{ table_name: 'city', table_schema: 'public', table_type: 'BASE TABLE' }],
      columns: [
        { table_name: 'city', table_schema: 'public', column_name: 'name', data_type: 'text', ordinal_position: 1 },
        {
          table_name: 'city',
          table_schema: 'public',
          column_name: 'population',
          data_type: 'integer',
          ordinal_position: 2,
        },
      ],
      constraints: [],
    };
    const ast = new Parser().astify("SELECT name FROM public.city WHERE population > 2000000 AND name = 'Tallinn'", {
      database: 'Postgresql',
    });

    const query = mapSqlAstToQueryState(ast, INITIAL_STATE, metadata);
    const population = query.columns.find((column) => column.column_name === 'population');
    const name = query.columns.find((column) => column.column_name === 'name');

    expect(population).toMatchObject({
      display_in_query: false,
      column_conditions: ['> 2000000', ''],
    });
    expect(name.column_conditions[0]).toBe("= 'Tallinn'");
  });

  test('replaces stale canvas tables, joins, and CTEs when importing a new query', () => {
    const metadata = {
      tables: [{ table_name: 'country', table_schema: 'public', table_type: 'BASE TABLE' }],
      columns: [
        { table_name: 'country', table_schema: 'public', column_name: 'name', data_type: 'text', ordinal_position: 1 },
      ],
      constraints: [],
    };
    const staleQuery = {
      ...INITIAL_STATE,
      tables: [{ id: 99, table_name: 'old_table', table_schema: 'public', columns: [] }],
      columns: [{ id: 99, table_name: 'old_table', column_name: 'old_column', column_conditions: [] }],
      joins: [{ id: 99, conditions: [] }],
      ctes: [{ id: 'old-cte', name: 'old_cte', query: INITIAL_STATE }],
    };
    const ast = new Parser().astify('SELECT name FROM public.country', { database: 'Postgresql' });

    const query = mapSqlAstToQueryState(ast, staleQuery, metadata);

    expect(query.tables.map((table) => table.table_name)).toEqual(['country']);
    expect(query.columns.map((column) => column.column_name)).toEqual(['name']);
    expect(query.joins).toEqual([]);
    expect(query.ctes).toEqual([]);
    expect(query.where).toEqual([]);
  });
});
