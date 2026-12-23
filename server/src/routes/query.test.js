import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import test from 'node:test';
// eslint-disable-next-line import/extensions
import { boundQueryWithPositionMap, createQueryRouter, mapPostgresPosition } from './query.js';

const runRouteWithPostgresError = async (sql, position) => {
  let submittedQuery;
  let ended = false;
  const app = express();
  app.use(express.json());
  app.use(createQueryRouter({
    sessionMiddleware: (_req, _res, next) => next(),
    databaseConnector: async () => ({
      query: async ({ text }) => {
        submittedQuery = text;
        const error = new Error('syntax error at or near "FROM"');
        error.code = '42601';
        error.position = position;
        throw error;
      },
      end: async () => { ended = true; }
    })
  }));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/query`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ database: 'world', sql })
    });
    return { response, submittedQuery, wasClosed: () => ended };
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => {
        if (error) reject(error);
        else resolve();
      });
    });
  }
};

const getLineAndColumn = (sql, position) => {
  const beforePosition = Array.from(sql).slice(0, position - 1).join('');
  const lines = beforePosition.split('\n');
  return { line: lines.length, column: Array.from(lines[lines.length - 1]).length + 1 };
};

test('maps JK-04B SELECT-wrapper position 27 to original position 12', () => {
  const sql = 'SELECT id,\nFROM public.city';
  const bounded = boundQueryWithPositionMap(sql, 1000);

  assert.equal(
    bounded.query,
    'SELECT * FROM (SELECT id,\nFROM public.city\n) AS bounded_query LIMIT 1000'
  );
  const originalPosition = mapPostgresPosition(27, bounded.positionSegments);
  assert.equal(originalPosition, 12);
  assert.deepEqual(getLineAndColumn(sql, originalPosition), { line: 2, column: 1 });
});

test('maps CRLF and multibyte source text through a SELECT wrapper', () => {
  const sql = 'SELECT \'Å\',\r\nFROM public.city';
  const bounded = boundQueryWithPositionMap(sql, 50);
  const generatedPosition = Array.from('SELECT * FROM (').length + sql.indexOf('FROM') + 1;
  const originalPosition = mapPostgresPosition(generatedPosition, bounded.positionSegments);

  assert.equal(originalPosition, sql.indexOf('FROM') + 1);
  assert.deepEqual(getLineAndColumn(sql, originalPosition), { line: 2, column: 1 });
});

test('keeps positions accurate for an unwrapped statement', () => {
  const sql = 'UPDATE public.city SET id = 1';
  const bounded = boundQueryWithPositionMap(sql, 1000);

  assert.equal(bounded.query, sql);
  assert.equal(mapPostgresPosition(8, bounded.positionSegments), 8);
});

test('maps wrapped RETURNING mutation positions and ignores positions in generated syntax', () => {
  const tableName = 'city';
  const sql = `DELETE FROM public.${tableName} WHERE id =\nRETURNING id`;
  const bounded = boundQueryWithPositionMap(sql, 1000);
  const generatedReturningPosition = Array.from(bounded.query.slice(0, bounded.query.indexOf('RETURNING'))).length + 1;

  assert.equal(bounded.query, 'WITH bounded_query AS (DELETE FROM public.city WHERE id =\nRETURNING id\n) SELECT * FROM bounded_query LIMIT 1000');
  assert.equal(
    mapPostgresPosition(generatedReturningPosition, bounded.positionSegments),
    Array.from(sql.slice(0, sql.indexOf('RETURNING'))).length + 1
  );
  const generatedLimitPosition = Array.from(bounded.query.slice(0, bounded.query.indexOf('LIMIT'))).length + 1;
  assert.equal(mapPostgresPosition(generatedLimitPosition, bounded.positionSegments), undefined);
  assert.equal(mapPostgresPosition(undefined, bounded.positionSegments), undefined);
});

test('maps the preserved CTE segment in a wrapped mutation', () => {
  const tableName = 'city';
  const sql = `WITH source AS (SELECT 1 AS id)\nDELETE FROM public.${tableName} WHERE id = 1 RETURNING id`;
  const bounded = boundQueryWithPositionMap(sql, 1000);
  const sourcePosition = Array.from(bounded.query.slice(0, bounded.query.indexOf('SELECT 1'))).length + 1;

  assert.equal(mapPostgresPosition(sourcePosition, bounded.positionSegments), sql.indexOf('SELECT 1') + 1);
});

test('maps the actual JK-04B route error response from wrapped position 27 to editor line 2 column 1', async () => {
  const sql = 'SELECT id,\nFROM public.city';
  const { response, submittedQuery, wasClosed } = await runRouteWithPostgresError(sql, 27);
  const body = await response.json();

  assert.equal(submittedQuery, 'SELECT * FROM (SELECT id,\nFROM public.city\n) AS bounded_query LIMIT 1000');
  assert.equal(response.status, 400);
  assert.deepEqual(body, {
    message: 'syntax error at or near "FROM"',
    code: '42601',
    position: 12
  });
  assert.deepEqual(getLineAndColumn(sql, body.position), { line: 2, column: 1 });
  assert.equal(wasClosed(), true);
});

test('maps the actual route position across a supplementary Unicode character', async () => {
  const sql = 'SELECT "😀",\nFROM public.city';
  const sourcePosition = Array.from(sql.slice(0, sql.indexOf('FROM'))).length + 1;
  const wrappedPosition = Array.from('SELECT * FROM (').length + sourcePosition;
  const { response, submittedQuery } = await runRouteWithPostgresError(sql, wrappedPosition);
  const body = await response.json();

  assert.equal(submittedQuery, `SELECT * FROM (${sql}\n) AS bounded_query LIMIT 1000`);
  assert.equal(body.position, sourcePosition);
  assert.deepEqual(getLineAndColumn(sql, body.position), { line: 2, column: 1 });
});
