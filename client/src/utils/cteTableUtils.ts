import { CTEType, QueryColumnType, QueryTableType } from '../types/queryTypes';
import { createEmptyColumn } from './columnUtils';

export const CTE_DRAG_DATA_TYPE = 'application/x-query-cte';

export const createCteTable = (cte: CTEType, requireWildcardColumns = false): QueryTableType => {
  const selectedColumns = (cte.query?.columns || []).filter((column) => column?.display_in_query);
  const sourceTables = cte.query?.tables || [];
  const tableId = -1;

  const outputs = selectedColumns.flatMap((column) => {
    if (column.column_name === '*' && !column.column_alias && !column.is_window_function && !column.column_aggregate) {
      const source = sourceTables.find((table) => table.id === column.table_id);
      const sourceColumns = (source?.columns || []).filter((item) => item.column_name && item.column_name !== '*');
      if (requireWildcardColumns && !sourceColumns.length) {
        const reference = column.table_alias || column.table_name;
        throw new Error(`Cannot resolve columns for ${reference ? `${reference}.*` : '*'} in CTE "${cte.name}".`);
      }
      return sourceColumns
        .sort((a, b) => a.ordinal_position - b.ordinal_position)
        .map((item) => ({
          name: item.column_name,
          dataType: item.data_type,
        }));
    }

    const name =
      column.column_alias ||
      (column.selectLiteral !== undefined ? '?column?' : '') ||
      (column.is_window_function ? `${column.window_function_name?.toLowerCase() || 'row_number'}_result` : '') ||
      (column.column_name === '*' ? column.column_aggregate.toLowerCase() : column.column_name);
    return [{ name, dataType: column.data_type }];
  });

  const columns: QueryColumnType[] = outputs.map(({ name, dataType }, index) =>
    createEmptyColumn({
      column_name: name,
      column_name_original: name,
      data_type: dataType,
      ordinal_position: index + 1,
      table_name: cte.name,
      table_schema: '',
      table_alias: '',
      table_id: tableId,
    }),
  );

  return {
    id: tableId,
    table_name: cte.name,
    table_schema: '',
    table_type: 'CTE',
    table_alias: '',
    selectIndex: 0,
    columns,
  };
};
