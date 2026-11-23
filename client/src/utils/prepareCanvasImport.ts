import { AST, Parser } from 'node-sql-parser';
import { QueryType } from '../types/queryTypes';
import { buildQuery } from './queryBuilder';
import {
  assertCanvasImportPreserved,
  mapSqlAstToQueryState,
  normalizeSqlForCanvas,
  SqlCanvasMetadata,
} from './sqlToCanvas';

export const prepareCanvasImport = (
  sql: string,
  template: QueryType,
  metadata: SqlCanvasMetadata,
  queries: QueryType[],
): QueryType => {
  const parser = new Parser();
  const parse = (text: string) => parser.astify(normalizeSqlForCanvas(text), { database: 'Postgresql' });
  const original = parse(sql);
  const candidate = mapSqlAstToQueryState(original, template, metadata);
  const generated = buildQuery({ data: candidate, queries: [...queries, candidate] });

  let generatedAst: AST | AST[];
  try {
    generatedAst = parse(generated);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Could not verify generated SQL: ${message}`);
  }
  assertCanvasImportPreserved(original, generatedAst);
  return { ...candidate, sql: generated };
};
