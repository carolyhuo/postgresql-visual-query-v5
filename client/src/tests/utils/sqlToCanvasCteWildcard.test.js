import { Parser } from 'node-sql-parser';
import { INITIAL_STATE } from '../../reducers/queryReducer';
import { buildQuery } from '../../utils/queryBuilder';
import { mapSqlAstToQueryState } from '../../utils/sqlToCanvas';

const parser = new Parser();
const tables = ['city', 'country'].map((table_name) => ({
  table_name,
  table_schema: 'public',
  table_type: 'BASE TABLE',
}));
const columns = [
  ['city', 'name', 'text', 2],
  ['country', 'code', 'text', 1],
  ['city', 'id', 'integer', 1],
  ['city', 'countrycode', 'text', 3],
].map(([table_name, column_name, data_type, ordinal_position]) => ({
  table_name,
  column_name,
  data_type,
  ordinal_position,
  table_schema: 'public',
}));
const metadata = { tables, columns, constraints: [] };
const importSql = (sql) =>
  mapSqlAstToQueryState(parser.astify(sql, { database: 'Postgresql' }), INITIAL_STATE, metadata);

test('expands a CTE wildcard to ordered output columns without rewriting the wildcard SQL', () => {
  const query = importSql('WITH x AS (SELECT * FROM public.city) SELECT * FROM x;');

  expect(query.tables[0].columns.map(({ column_name, data_type }) => [column_name, data_type])).toEqual([
    ['id', 'integer'],
    ['name', 'text'],
    ['countrycode', 'text'],
  ]);
  expect(buildQuery({ data: query, queries: [] })).toMatch(/city\.\*[\s\S]*x\.\*/);
});

test('resolves a qualified wildcard from one joined source and passes its columns to a later CTE', () => {
  const query = importSql(`
    WITH x AS (SELECT c.* FROM public.city AS c JOIN public.country AS p ON c.countrycode = p.code),
         y AS (SELECT * FROM x)
    SELECT id FROM y;
  `);

  expect(query.tables[0].columns.map(({ column_name }) => column_name)).toEqual(['id', 'name', 'countrycode']);
  expect(buildQuery({ data: query, queries: [] })).toContain('c.*');
});

test('rejects an unresolved CTE wildcard instead of creating a literal star column', () => {
  expect(() => importSql('WITH x AS (SELECT * FROM missing_table) SELECT * FROM x;')).toThrow(
    'Cannot resolve columns for missing_table.* in CTE "x".',
  );
});

test.each([
  'WITH RECURSIVE nums(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM nums WHERE n < 5) SELECT n FROM nums;',
  'WITH x AS (WITH RECURSIVE nums AS (SELECT 1 AS n UNION ALL SELECT n + 1 FROM nums WHERE n < 5) SELECT n FROM nums) SELECT n FROM x;',
])('preserves the anchor, recursive term and output column: %s', (sql) => {
  const query = importSql(sql);
  const recursive = query.ctes[0].recursive ? query.ctes[0] : query.ctes[0].query.ctes[0];
  expect(recursive.recursive).toBe(true);
  expect(recursive.query.sets[0].type).toBe('unionall');
  expect(recursive.query.sets[0].query.tables[0]).toMatchObject({ table_type: 'CTE', table_name: 'nums' });
  expect(query.tables[0].columns.map((column) => column.column_name)).toEqual(['n']);
  expect(buildQuery({ data: query, queries: [] })).toMatch(/WITH RECURSIVE[\s\S]*UNION ALL[\s\S]*FROM nums/);
});
