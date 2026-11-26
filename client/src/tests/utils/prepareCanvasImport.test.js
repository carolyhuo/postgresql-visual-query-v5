import { Parser } from 'node-sql-parser';
import { INITIAL_STATE } from '../../reducers/queryReducer';
import { prepareCanvasImport } from '../../utils/prepareCanvasImport';
import * as queryBuilder from '../../utils/queryBuilder';
import { assertCanvasImportPreserved } from '../../utils/sqlToCanvas';

const schema = { city: ['id', 'name', 'countrycode', 'population'], countrylanguage: ['countrycode', 'language'] };
const metadata = {
  tables: Object.keys(schema).map((table_name) => ({ table_name, table_schema: 'public', table_type: 'BASE TABLE' })),
  columns: Object.entries(schema).flatMap(([table_name, columns]) =>
    columns.map((column_name, index) => ({
      table_name,
      column_name,
      table_schema: 'public',
      ordinal_position: index + 1,
      data_type: 'text',
    })),
  ),
  constraints: [],
};
const prepare = (sql) => prepareCanvasImport(sql, INITIAL_STATE, metadata, []);
const parse = (sql) => new Parser().astify(sql, { database: 'Postgresql' });
const using = 'SELECT c.name, l.language FROM public.city c JOIN public.countrylanguage l USING (countrycode);';
const named = 'SELECT name, ROW_NUMBER() OVER w AS r FROM public.city WINDOW w AS (PARTITION BY countrycode ORDER BY population);';
const literal = 'WITH x AS (SELECT 1 AS n) SELECT n FROM x;';

test('generates JOIN USING and exposes the matching columns as a diagram connection', () => {
  const result = prepare(using);
  expect(result.sql).toMatch(/INNER JOIN public.countrylanguage AS l USING \(countrycode\)/);
  expect(result.joins[0].conditions[0]).toMatchObject({ main_column: 'countrycode', secondary_column: 'countrycode' });
});

test('keeps the merged key and wildcard unqualified in a full JOIN USING', () => {
  const result = prepare('SELECT countrycode, * FROM public.city c FULL OUTER JOIN public.countrylanguage l USING (countrycode);');
  expect(result.sql).toMatch(/SELECT\s+countrycode, \*/);
  expect(result.sql).toContain('FULL OUTER JOIN public.countrylanguage AS l USING (countrycode)');
});

test('expands a named window within its own SELECT and keeps both its settings', () => {
  const result = prepare(named);
  expect(result.sql).toContain('OVER (PARTITION BY "city"."countrycode" ORDER BY "city"."population" ASC)');
  expect(result.columns[1]).toMatchObject({ window_partition_by: '"city"."countrycode"', window_order_by: '"city"."population" ASC' });
});

test('keeps a tableless CTE with its literal and output alias', () => {
  const result = prepare(literal);
  expect(result.sql).toMatch(/WITH x AS \(\s*SELECT\s+1 AS n\s*\)\s*SELECT\s+x.n\s+FROM x/);
  expect(result.tables[0].columns.map((column) => column.column_name)).toEqual(['n']);
});

test.each([
  [using, 'SELECT c.name, l.language FROM public.city c CROSS JOIN public.countrylanguage l;', 'FROM or JOIN'],
  [named, 'SELECT name, ROW_NUMBER() OVER () AS r FROM public.city;', 'window specifications'],
  [literal, 'SELECT x.n FROM x;', 'WITH definitions'],
])('rejects semantically changed output before committing it: %s', (input, output, message) => {
  expect(() => assertCanvasImportPreserved(parse(input), parse(output))).toThrow(message);
});

test('rejects generated SQL that cannot be parsed and leaves the caller state untouched', () => {
  const previous = prepare(literal);
  const before = JSON.stringify(previous);
  const builder = jest.spyOn(queryBuilder, 'buildQuery').mockReturnValueOnce('SELECT (');
  try {
    expect(() => prepareCanvasImport(
      'SELECT name FROM public.city WHERE population BETWEEN 100 AND 200;',
      previous,
      metadata,
      [],
    )).toThrow('Could not verify generated SQL');
    expect(JSON.stringify(previous)).toBe(before);
  } finally {
    builder.mockRestore();
  }
});

test('imports a BETWEEN filter without losing its upper bound', () => {
  const result = prepare('SELECT name FROM public.city WHERE population BETWEEN 100 AND 200;');
  expect(result.sql).toContain('BETWEEN 100 AND 200');
});
