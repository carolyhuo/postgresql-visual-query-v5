import { AST } from 'node-sql-parser';
import { sqlTokens } from './sqlTokens';
import { parseCanvasSql } from './canvasSqlParser';
import { CTEType, QueryType } from '../types/queryTypes';
import { buildQuery } from './queryBuilder';
import {
  assertCanvasImportPreserved,
  mapSqlAstToQueryState,
  SqlCanvasMetadata,
} from './sqlToCanvas';

export const prepareCanvasImport = (
  sql: string,
  template: QueryType,
  metadata: SqlCanvasMetadata,
  queries: QueryType[],
  inheritedCtes: CTEType[] = [],
): QueryType => {
  const original = parseCanvasSql(sql);
  const quotedIdentifiers = new Set(
    sqlTokens(sql).map((token) => token.text).filter((token) => token.startsWith('"'))
      .map((identifier) => identifier.slice(1, -1).replace(/""/g, '"')),
  );
  const candidate = mapSqlAstToQueryState(original, template, metadata, quotedIdentifiers, inheritedCtes);
  const generated = buildQuery({ data: candidate, queries: [...queries, candidate] });

  let generatedAst: AST | AST[];
  try {
    generatedAst = parseCanvasSql(generated);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Could not verify generated SQL: ${message}`);
  }
  assertCanvasImportPreserved(original, generatedAst);
  return { ...candidate, sql: generated, sqlDraft: undefined };
};
