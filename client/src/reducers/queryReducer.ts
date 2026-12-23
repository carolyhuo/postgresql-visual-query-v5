import _ from 'lodash';
import randomColor from 'randomcolor';
import {
  ADD_COLUMN,
  ADD_CTE,
  ADD_JOIN,
  ADD_RESULT_REJECTED,
  ADD_RESULT_FULFILLED,
  ADD_SET,
  ADD_TABLE,
  CHANGE_QUERY_TYPE,
  DELETE_QUERY,
  RESET_QUERY,
  GENERATE_SQL,
  QUERYING,
  REMOVE_COLUMN,
  REMOVE_CTE,
  REMOVE_JOIN,
  REMOVE_SET,
  REMOVE_TABLE,
  SET_ACTIVE_QUERY,
  SET_LIMIT_VALUE,
  SWITCH_DISTINCT,
  SWITCH_RETURNING,
  SWITCH_FROM_QUERY,
  UPDATE_FROM_QUERY,
  SWITCH_LIMIT,
  SWITCH_TIES,
  UPDATE_COLUMN,
  UPDATE_COLUMN_OPERAND,
  UPDATE_COLUMNS_ORDER,
  UPDATE_JOIN,
  UPDATE_JOIN_NEW_TABLE,
  UPDATE_JOINS_ORDER,
  UPDATE_SET,
  UPDATE_SETS_ORDER,
  UPDATE_SQL,
  UPDATE_TABLE,
  UPDATE_TABLE_POSITIONS,
  UPDATE_VALIDITY,
  ADD_ROWS,
  REMOVE_ROWS,
  ADD_USING,
  UPDATE_USING,
  REMOVE_USING,
  CHANGE_DEFAULT_VALUE,
  ADD_FILTER_ROW,
  REMOVE_FILTER_ROW,
  UPDATE_COLUMN_FILTER,
  SET_ACTIVE_TAB,
  UPDATE_ACTIVE_CTE_FROM_CANVAS,
} from '../actions/queryActions';
import { buildQuery } from '../utils/queryBuilder';
import {
  IMPORT_QUERY_WORKSPACES, ImportQueryWorkspacesAction, RESTORE_QUERY_WORKSPACE, RestoreQueryWorkspaceAction,
} from '../actions/queriesActions';
import { QueryType } from '../types/queryTypes';
import { QueryActions } from '../types/actions/queryActionTypes';
import { Reducer } from 'redux';
import { createEmptyColumn } from '../utils/columnUtils';
import { getActiveCteDependencyError, replaceCteAndRefreshDependents } from '../utils/cteTableUtils';

export const INITIAL_STATE: QueryType = {
  id: 0,
  activeTab: 'main',
  columns: [],
  ctes: [],
  withRecursive: false,
  defaultValue: 'DEFAULT',
  distinct: false,
  offset: 0,
  error: null,
  filterRows: 1,
  fromQuery: false,
  isDragAndDrop: true,
  joins: [],
  lastColumnId: 0,
  lastTableId: 0,
  limit: false,
  limitValue: 50,
  mainQueryBackup: null,
  querying: false,
  queryName: 'Main',
  queryType: 'SELECT',
  queryValid: true,
  result: null,
  returning: false,
  rows: 1,
  sets: [],
  sql: '',
  subqueryId: 0,
  subquerySql: '',
  tables: [],
  using: [],
  withTies: false,
};

const switchActiveTab = (state: QueryType, targetTabId: string): QueryType => {
  const currentTabId = state.activeTab || 'main';
  const ctes = state.ctes || [];
  const targetCte =
    targetTabId === 'main'
      ? undefined
      : ctes.find((cte) => cte.id === targetTabId) || ctes.find((cte) => cte.name === targetTabId);
  if (targetTabId !== 'main' && !targetCte) {
    return state;
  }

  const resolvedTargetTabId = targetCte?.id || 'main';
  const currentCte =
    currentTabId === 'main'
      ? undefined
      : ctes.find((cte) => cte.id === currentTabId) || ctes.find((cte) => cte.name === currentTabId);
  const resolvedCurrentTabId = currentCte?.id || currentTabId;

  if (resolvedTargetTabId === resolvedCurrentTabId) {
    return state;
  }

  const currentWorkspace = _.cloneDeep(_.omit(state, ['ctes', 'activeTab', 'mainQueryBackup', 'id', 'queryName']));
  let mainQueryBackup = state.mainQueryBackup || null;
  let updatedCtes = ctes;

  if (resolvedCurrentTabId === 'main') {
    mainQueryBackup = _.cloneDeep({
      ..._.omit(state, ['ctes', 'activeTab', 'mainQueryBackup']),
      ...currentWorkspace,
    });
  } else if (currentCte) {
    updatedCtes = ctes.map((cte) =>
      cte.id === currentCte.id
        ? {
            ...cte,
            query: {
              ..._.omit(INITIAL_STATE, ['ctes', 'activeTab', 'mainQueryBackup']),
              ..._.cloneDeep(_.omit(cte.query || {}, ['activeTab', 'mainQueryBackup'])),
              ...currentWorkspace,
              id: cte.query?.id ?? -1,
              queryName: cte.query?.queryName ?? cte.name,
            },
          }
        : cte,
    );
  }

  const targetWorkspace =
    resolvedTargetTabId === 'main' ? mainQueryBackup || INITIAL_STATE : targetCte?.query || INITIAL_STATE;
  const safeTargetWorkspace = {
    ..._.omit(INITIAL_STATE, ['ctes', 'activeTab', 'mainQueryBackup', 'id', 'queryName']),
    ..._.omit(targetWorkspace, ['ctes', 'activeTab', 'mainQueryBackup', 'id', 'queryName']),
    columns: targetWorkspace?.columns || [],
    joins: targetWorkspace?.joins || [],
    sets: targetWorkspace?.sets || [],
    tables: _.cloneDeep(targetWorkspace?.tables || []),
    using: targetWorkspace?.using || [],
    where: targetWorkspace?.where || [],
    sqlDraft: targetWorkspace.sqlDraft,
  };

  return {
    ...state,
    ...safeTargetWorkspace,
    activeTab: resolvedTargetTabId,
    ctes: updatedCtes,
    mainQueryBackup,
  };
};

const removeCteTableReferences = (query: QueryType, cteName: string): QueryType => {
  const tables = query.tables || [];
  const removedTables = tables.filter((table) => table.table_type === 'CTE' && table.table_name === cteName);
  const removedTableIds = new Set(removedTables.map((table) => table.id));
  const isRemovedTableReference = (
    table: { id?: number; table_name?: string; table_schema?: string } | null | undefined,
  ) =>
    !!table &&
    ((table.id !== undefined && removedTableIds.has(table.id)) ||
      (table.table_name === cteName && (!table.table_schema || table.table_schema === '')));

  return {
    ...query,
    tables: tables.filter((table) => !isRemovedTableReference(table)),
    columns: (query.columns || []).filter(
      (column) =>
        !removedTableIds.has(column.table_id) &&
        !(column.table_name === cteName && (!column.table_schema || column.table_schema === '')),
    ),
    joins: (query.joins || []).filter(
      (join) =>
        !isRemovedTableReference(join.main_table) &&
        !(join.conditions || []).some(
          (condition) =>
            isRemovedTableReference(condition.main_table) || isRemovedTableReference(condition.secondary_table),
        ),
    ),
    using: (query.using || []).filter(
      (using) =>
        !isRemovedTableReference(using.main_table) &&
        !(using.conditions || []).some((condition) => isRemovedTableReference(condition.secondary_table)),
    ),
  };
};

const removeAllCteTableReferences = (query: QueryType, ctes: QueryType['ctes'] = []) =>
  ctes.reduce((cleanedQuery, cte) => removeCteTableReferences(cleanedQuery, cte.name), query);

type QueryReducerAction = QueryActions | ImportQueryWorkspacesAction | RestoreQueryWorkspaceAction;

const reduceQuery: Reducer<QueryType, QueryReducerAction> = (state = INITIAL_STATE, action) => {
  switch (action.type) {
    case RESTORE_QUERY_WORKSPACE:
      return { ...INITIAL_STATE, ...action.payload.active };
    case IMPORT_QUERY_WORKSPACES:
      return action.payload.first;
    case SET_ACTIVE_QUERY: {
      const activeQuery = _.cloneDeep(action.payload);
      const { queryName } = activeQuery;

      return {
        ...state,
        ...activeQuery,
        withRecursive: Boolean(activeQuery.withRecursive),
        sqlDraft: activeQuery.sqlDraft,
        queryName,
      };
    }
    case ADD_CTE: {
      const cteQuery = {
        ..._.cloneDeep(INITIAL_STATE),
        id: -1,
        queryName: action.payload.name,
        tables: [],
        columns: [],
        joins: [],
        sets: [],
        using: [],
        where: [],
      };

      return {
        ...state,
        ctes: [
          ...(state.ctes || []),
          {
            ...action.payload,
            query: cteQuery,
          },
        ],
      };
    }
    case REMOVE_CTE: {
      const removedCte = (state.ctes || []).find((cte) => cte.id === action.payload);
      if (!removedCte) return state;

      const stateOnMain =
        state.activeTab === action.payload || state.activeTab === removedCte.name
          ? switchActiveTab(state, 'main')
          : state;
      const remainingCtes = (stateOnMain.ctes || []).filter((cte) => cte.id !== action.payload);
      const mainQueryBackup =
        stateOnMain.mainQueryBackup
          ? removeCteTableReferences(stateOnMain.mainQueryBackup, removedCte.name)
          : stateOnMain.mainQueryBackup;
      const cleanedState = removeCteTableReferences(stateOnMain, removedCte.name);

      return {
        ...cleanedState,
        mainQueryBackup,
        ctes: remainingCtes.map((cte) => ({
          ...cte,
          query: removeCteTableReferences(cte.query, removedCte.name),
        })),
      };
    }
    case SET_ACTIVE_TAB: {
      return switchActiveTab(state, action.payload);
    }
    case UPDATE_ACTIVE_CTE_FROM_CANVAS: {
      const ctes = state.ctes || [];
      const activeCte = ctes.find(
        (cte) => cte.id === state.activeTab || cte.name === state.activeTab,
      );
      if (!activeCte || state.activeTab === 'main') {
        return state;
      }

      const importedQuery = action.payload;
      const cteQuery = {
        ..._.omit(INITIAL_STATE, ['ctes', 'activeTab', 'mainQueryBackup', 'id', 'queryName']),
        ..._.omit(importedQuery, ['activeTab', 'mainQueryBackup', 'id', 'queryName']),
        id: activeCte.query?.id ?? -1,
        queryName: activeCte.name,
        activeTab: 'main',
        mainQueryBackup: null,
      };

      const updated = replaceCteAndRefreshDependents(
        ctes,
        { ...activeCte, query: cteQuery },
        state.mainQueryBackup,
      );
      const mainQueryBackup = updated.mainQueryBackup && {
        ...updated.mainQueryBackup,
        sql: buildQuery({
          data: { ...updated.mainQueryBackup, activeTab: 'main', ctes: updated.ctes },
          queries: action.queries || [],
        }),
        result: null,
        error: null,
      };

      return {
        ...state,
        ..._.omit(importedQuery, ['ctes', 'activeTab', 'mainQueryBackup', 'id', 'queryName']),
        activeTab: state.activeTab,
        ctes: updated.ctes,
        mainQueryBackup,
        cteDependencyError: undefined,
      };
    }
    case ADD_COLUMN: {
      const baseColumn = _.cloneDeep(action.payload);

      // Find existing columns with the same name
      const existingColumns = state.columns.filter(
        (stateColumn) => stateColumn.column_name === action.payload.column_name,
      );

      // Set alias if there are existing columns with the same name
      let columnAlias = '';
      if (existingColumns.length > 0) {
        columnAlias = `${baseColumn.column_name}_${existingColumns.length + 1}`;
      }

      // Create column using utility function with specific overrides
      const column = createEmptyColumn({
        ...baseColumn,
        id: state.lastColumnId + 1,
        column_name: action.payload.column_name,
        column_name_original: action.payload.column_name,
        column_alias: columnAlias,
        column_filters: Array.from({ length: state.filterRows }, (_, index) => ({ id: index, filter: '' })),
        column_values: Array.from({ length: state.rows }, (_, index) => ({ id: index, value: state.defaultValue })),
      });

      // Handle column alias for copies
      const copies = state.columns.filter(
        (stateColumn) =>
          _.isEqual(stateColumn.table_name, column.table_name) &&
          _.isEqual(stateColumn.table_schema, column.table_schema) &&
          _.isEqual(stateColumn.column_name, column.column_name),
      );

      let largestCopy = 0;

      copies.forEach((copy) => {
        if (_.includes(copy.column_alias, `${column.column_name}_`, 0)) {
          const numb = copy.column_alias.replace(/[^0-9]/g, '');

          if (parseInt(numb, 10) > largestCopy) {
            largestCopy = parseInt(numb, 10);
          }
        }
      });

      if (copies.length > 0 && largestCopy === 0) {
        column.column_alias = `${column.column_name}_1`;
      }

      if (largestCopy > 0) {
        const index = largestCopy + 1;
        column.column_alias = `${column.column_name}_${index}`;
      }

      return {
        ...state,
        columns: [...state.columns, column],
        lastColumnId: column.id,
      };
    }
    case CHANGE_QUERY_TYPE: {
      if (action.payload !== 'SELECT') {
        const mainState = (state.activeTab || 'main') === 'main' ? state : switchActiveTab(state, 'main');
        const selectStateBackup =
          mainState.queryType === 'SELECT'
            ? _.cloneDeep(_.omit(mainState, ['selectStateBackup']))
            : mainState.selectStateBackup;
        const cleanedState = removeAllCteTableReferences(mainState, mainState.ctes);
        const mainQueryBackup = cleanedState.mainQueryBackup
          ? removeAllCteTableReferences(cleanedState.mainQueryBackup, cleanedState.ctes)
          : cleanedState.mainQueryBackup;

        return {
          ...cleanedState,
          activeTab: 'main',
          mainQueryBackup,
          selectStateBackup,
          queryType: action.payload,
        };
      }

      if (state.queryType !== 'SELECT' && state.selectStateBackup) {
        return {
          ..._.cloneDeep(_.omit(state.selectStateBackup, ['selectStateBackup'])),
          selectStateBackup: null,
          queryType: 'SELECT',
        };
      }

      return {
        ...state,
        queryType: action.payload,
      };
    }
    case CHANGE_DEFAULT_VALUE: {
      return {
        ...state,
        defaultValue: state.defaultValue === 'DEFAULT' ? 'NULL' : 'DEFAULT',
      };
    }
    case ADD_ROWS: {
      const columns = _.cloneDeep(state.columns);
      columns.forEach((column) => {
        column.column_values.push({ id: state.rows, value: state.defaultValue });
      });

      return {
        ...state,
        columns,
        rows: state.rows + 1,
      };
    }
    case REMOVE_ROWS: {
      if (state.rows > 1) {
        const columns = _.cloneDeep(state.columns);
        columns.forEach((column) => {
          column.column_values.splice(-1);
        });

        return {
          ...state,
          columns,
          rows: state.rows - 1,
        };
      }
      return {
        ...state,
      };
    }
    case ADD_FILTER_ROW: {
      const columns = _.cloneDeep(state.columns);
      columns.forEach((column) => {
        column.column_filters.push({ id: state.filterRows, filter: '' });
      });

      return {
        ...state,
        columns,
        filterRows: state.filterRows + 1,
      };
    }
    case REMOVE_FILTER_ROW: {
      if (state.filterRows > 1) {
        const columns = _.cloneDeep(state.columns);
        columns.forEach((column) => {
          column.column_filters.splice(-1);
        });

        return {
          ...state,
          columns,
          filterRows: state.filterRows - 1,
        };
      }

      return {
        ...state,
      };
    }
    case UPDATE_COLUMN_FILTER: {
      return {
        ...state,
        columns: state.columns.map((column) => {
          if (column.id === action.payload.columnId) {
            return {
              ...column,
              column_filters: column.column_filters.map((filter) => {
                if (filter.id === action.payload.filterId) {
                  return {
                    ...filter,
                    filter: action.payload.filter,
                  };
                }
                return filter;
              }),
            };
          }
          return column;
        }),
      };
    }
    case UPDATE_FROM_QUERY: {
      const subQuery = action.payload;

      return {
        ...state,
        subqueryId: subQuery.subqueryId,
        subquerySql: subQuery.subquerySql,
      };
    }
    case UPDATE_COLUMN: {
      const updatedColumn = action.payload;
      return {
        ...state,
        columns: state.columns.map((column) => (_.isEqual(column.id, updatedColumn.id) ? updatedColumn : column)),
      };
    }
    case UPDATE_COLUMN_OPERAND: {
      return {
        ...state,
        columns: state.columns.map((column) =>
          column.id === action.payload.id
            ? {
                ...column,
                column_filter_operand: action.payload.operand,
              }
            : column,
        ),
      };
    }
    case REMOVE_COLUMN: {
      const removableColumn = action.payload;

      const filteredColumns = state.columns.filter(
        (column) => !(_.isEqual(column.table_id, removableColumn.table_id) && _.isEqual(column.id, removableColumn.id)),
      );

      if (filteredColumns.length) {
        filteredColumns[filteredColumns.length - 1].column_filter_operand = '';
      }

      return {
        ...state,
        columns: filteredColumns,
      };
    }
    case UPDATE_COLUMNS_ORDER: {
      return {
        ...state,
        columns: action.payload,
      };
    }
    case ADD_TABLE: {
      const table = _.cloneDeep(action.payload);

      table.id = state.lastTableId + 1;
      table.table_alias = '';

      const tablesCount = state.tables.length;
      const copies = state.tables.filter(
        (stateTable) =>
          _.isEqual(stateTable.table_name, table.table_name) && _.isEqual(stateTable.table_schema, table.table_schema),
      );

      let largestCopy = 0;

      copies.forEach((copy) => {
        if (_.includes(copy.table_alias, `${table.table_name}_`, 0)) {
          const numb = copy.table_alias.replace(/[^0-9]/g, '');

          if (parseInt(numb, 10) > largestCopy) {
            largestCopy = parseInt(numb, 10);
          }
        }
      });

      if (copies.length > 0 && largestCopy === 0) {
        table.table_alias = `${table.table_name}_1`;
      }

      if (largestCopy > 0) {
        const index = largestCopy + 1;
        table.table_alias = `${table.table_name}_${index}`;
      }

      table.selectIndex = tablesCount;

      return {
        ...state,
        tables: [...state.tables, table],
        lastTableId: table.id,
      };
    }
    case REMOVE_TABLE: {
      const removableTable = action.payload;
      const filteredTables = state.tables.filter((table) => !_.isEqual(table.id, removableTable.id));
      const filteredColumns = state.columns.filter((column) => !_.isEqual(column.table_id, removableTable.id));

      // Remove any joins where this table is either the main table or referenced in any condition as secondary table
      const filteredJoins = state.joins.filter((join) => {
        // Filter out if this is the main table
        if (_.isEqual(join.main_table.id, removableTable.id)) {
          return false;
        }

        // Filter out if this table is referenced in any condition as secondary table
        return !join.conditions.some((condition) => _.isEqual(condition.secondary_table.id, removableTable.id));
      });

      const filteredUsing = state.using.filter((using) => !_.isEqual(using.main_table.id, removableTable.id));

      return {
        ...state,
        columns: filteredColumns,
        tables: filteredTables,
        joins: filteredJoins,
        using: filteredUsing,
      };
    }
    case UPDATE_TABLE: {
      const updatedTable = action.payload;
      const tableIndex = state.tables.findIndex((table) => _.isEqual(table.id, updatedTable.id));
      const tables = _.cloneDeep(state.tables);

      if (tableIndex > -1) {
        tables[tableIndex] = updatedTable;
      }

      // Create immutable copies of columns with updated table_alias
      const updatedColumns = state.columns.map((column) => {
        if (_.isEqual(column.table_id, updatedTable.id)) {
          return {
            ...column,
            table_alias: updatedTable.table_alias,
          };
        }
        return column;
      });

      // Create immutable copies of joins with updated table_alias
      const updatedJoins = state.joins.map((join) => {
        const joinCopy = { ...join };
        let needsUpdate = false;

        // If this join's main table is being updated
        if (_.isEqual(join.main_table.id, updatedTable.id)) {
          joinCopy.main_table = {
            ...join.main_table,
            table_alias: updatedTable.table_alias,
          };
          needsUpdate = true;
        }

        // Check all conditions for secondary table references
        const updatedConditions = join.conditions.map((condition) => {
          if (_.isEqual(condition.secondary_table.id, updatedTable.id)) {
            needsUpdate = true;
            return {
              ...condition,
              secondary_table: {
                ...condition.secondary_table,
                table_alias: updatedTable.table_alias,
              },
            };
          }
          return condition;
        });

        // Only create a new object if needed
        if (needsUpdate) {
          joinCopy.conditions = updatedConditions;
          return joinCopy;
        }

        return join;
      });

      return {
        ...state,
        columns: updatedColumns,
        tables,
        joins: updatedJoins,
      };
    }
    case UPDATE_TABLE_POSITIONS: {
      const positions = new Map(action.payload.map(({ id, position }) => [id, position]));
      return {
        ...state,
        tables: state.tables.map((table) => {
          const position = positions.get(table.id);
          return position ? { ...table, position: { ...position } } : table;
        }),
      };
    }
    case SWITCH_DISTINCT: {
      return {
        ...state,
        distinct: !state.distinct,
      };
    }
    case SWITCH_RETURNING: {
      return {
        ...state,
        returning: !state.returning,
      };
    }
    case SWITCH_FROM_QUERY: {
      return {
        ...state,
        fromQuery: !state.fromQuery,
      };
    }
    case SWITCH_LIMIT: {
      return {
        ...state,
        limit: !state.limit,
      };
    }
    case SWITCH_TIES: {
      return {
        ...state,
        withTies: !state.withTies,
      };
    }
    case SET_LIMIT_VALUE: {
      return {
        ...state,
        limitValue: action.payload,
      };
    }
    case ADD_USING: {
      let id = 0;

      if (state.using.length > 0) {
        id = state.using[state.using.length - 1].id + 1;
      }

      const usingTable = {
        id,
        main_table: {
          id: 0,
          table_name: '',
          table_schema: '',
          table_alias: '',
        },
        conditions: [],
      };

      return {
        ...state,
        using: [...state.using, usingTable],
      };
    }
    case UPDATE_USING: {
      const index = state.using.findIndex((item) => item.id === action.payload.using.id);
      if (index < 0) return state;
      const using = _.cloneDeep(state.using);

      if (action.payload.newTable) {
        const table = _.cloneDeep(action.payload.using.main_table);

        table.id = state.lastTableId + 1;
        table.table_alias = '';

        const copies = state.tables.filter(
          (stateTable) =>
            _.isEqual(stateTable.table_name, table.table_name) &&
            _.isEqual(stateTable.table_schema, table.table_schema),
        );

        let largestCopy = 0;

        copies.forEach((copy) => {
          if (_.includes(copy.table_alias, `${table.table_name}_`, 0)) {
            const numb = copy.table_alias.replace(/[^0-9]/g, '');

            if (parseInt(numb, 10) > largestCopy) {
              largestCopy = parseInt(numb, 10);
            }
          }
        });

        if (copies.length > 0 && largestCopy === 0) {
          table.table_alias = `${table.table_name}_1`;
        }

        if (largestCopy > 0) {
          const index = largestCopy + 1;
          table.table_alias = `${table.table_name}_${index}`;
        }

        using[index] = { ...action.payload.using, main_table: table };

        return {
          ...state,
          lastTableId: table.id,
          tables: [...state.tables, table],
          using,
        };
      }

      using[index] = action.payload.using;
      return { ...state, using };
    }
    case REMOVE_USING: {
      const filteredUsing = state.using.filter((using) => using.id !== action.payload.id);

      return {
        ...state,
        using: filteredUsing,
      };
    }
    case ADD_JOIN: {
      let id = 0;

      if (state.joins.length > 0) {
        id = state.joins[state.joins.length - 1].id + 1;
      }

      const join = {
        id,
        type: 'inner',
        color: randomColor({
          luminosity: 'bright',
        }),
        main_table: {
          table_name: '',
          table_schema: '',
          table_alias: '',
        },
        conditions: [],
      };

      return {
        ...state,
        joins: [...state.joins, join],
        isDragAndDrop: action.payload.isDragAndDrop,
      };
    }
    case UPDATE_JOIN: {
      const joins = _.cloneDeep(state.joins);

      if (action.payload.id > -1 && action.payload.id < state.joins.length) {
        const updatedJoin = action.payload;

        // Identify which tables are involved
        const mainTableKey = `${updatedJoin.main_table.table_schema}.${updatedJoin.main_table.table_name}.${updatedJoin.main_table.table_alias || ''}`;
        const secondaryTableKey =
          updatedJoin.conditions.length > 0
            ? `${updatedJoin.conditions[0].secondary_table.table_schema}.${updatedJoin.conditions[0].secondary_table.table_name}.${updatedJoin.conditions[0].secondary_table.table_alias || ''}`
            : null;

        if (secondaryTableKey) {
          const involvedTablesSorted = [mainTableKey, secondaryTableKey].sort().join('::');

          // Update the type for ALL joins between these two tables
          joins.forEach((join) => {
            if (join.conditions.length > 0) {
              const currentMainKey = `${join.main_table.table_schema}.${join.main_table.table_name}.${join.main_table.table_alias || ''}`;
              const currentSecondaryKey = `${join.conditions[0].secondary_table.table_schema}.${join.conditions[0].secondary_table.table_name}.${join.conditions[0].secondary_table.table_alias || ''}`;
              const currentPairKey = [currentMainKey, currentSecondaryKey].sort().join('::');

              if (currentPairKey === involvedTablesSorted) {
                join.type = updatedJoin.type; // Apply the same type to all
              }
            }
          });
        }

        // Replace the updated join as usual
        joins[updatedJoin.id] = updatedJoin;
      }

      return {
        ...state,
        joins,
      };
    }
    case UPDATE_JOIN_NEW_TABLE: {
      const table = _.cloneDeep(action.payload.main_table);

      table.id = state.lastTableId + 1;
      table.table_alias = '';

      const copies = state.tables.filter(
        (stateTable) =>
          _.isEqual(stateTable.table_name, table.table_name) && _.isEqual(stateTable.table_schema, table.table_schema),
      );

      let largestCopy = 0;

      copies.forEach((copy) => {
        if (_.includes(copy.table_alias, `${table.table_name}_`, 0)) {
          const numb = copy.table_alias.replace(/[^0-9]/g, '');

          if (parseInt(numb, 10) > largestCopy) {
            largestCopy = parseInt(numb, 10);
          }
        }
      });

      if (copies.length > 0 && largestCopy === 0) {
        table.table_alias = `${table.table_name}_1`;
      }

      if (largestCopy > 0) {
        const index = largestCopy + 1;
        table.table_alias = `${table.table_name}_${index}`;
      }

      const joins = _.cloneDeep(state.joins);

      if (action.payload.id > -1 && action.payload.id < state.joins.length) {
        joins[action.payload.id] = action.payload;
      }

      return {
        ...state,
        tables: [...state.tables, table],
        lastTableId: table.id,
        joins,
      };
    }
    case REMOVE_JOIN: {
      const filteredJoins = state.joins
        .filter((join) => join.id !== action.payload.id)
        .map((join, index) => ({
          ...join,
          id: index,
        }));

      return {
        ...state,
        joins: filteredJoins,
      };
    }
    case ADD_RESULT_FULFILLED: {
      // Limit number of rows kept in Redux state to prevent performance issues
      // Store only the first 1000 rows in state, but keep the total count
      const result = action.payload;

      if (result && result.rows && result.rows.length > 1000) {
        // Create a copy with limited rows but preserve metadata
        const limitedResult = {
          ...result,
          fullRowCount: result.rowCount, // Store the actual total count
          rows: result.rows.slice(0, 1000), // Keep only first 1000 rows in Redux state
          rowCount: result.rows.length, // Original row count
          hasMoreRows: true, // Flag indicating there are more rows
        };

        return {
          ...state,
          result: limitedResult,
          error: null,
          querying: false,
        };
      }

      return {
        ...state,
        result: result,
        error: null,
        querying: false,
      };
    }
    case UPDATE_JOINS_ORDER: {
      return {
        ...state,
        joins: action.payload,
      };
    }
    case DELETE_QUERY: {
      return INITIAL_STATE;
    }
    case RESET_QUERY: {
      return {
        ...INITIAL_STATE,
        id: state.id,
        queryType: action.payload,
      };
    }
    case GENERATE_SQL: {
      try {
        if (!['SELECT', 'DELETE', 'INSERT', 'UPDATE'].includes(state.queryType)) return state;
        const sql = buildQuery({ data: state, queries: action.payload.queries });
        const mainQueryBackup = state.activeTab && state.activeTab !== 'main' && state.mainQueryBackup
          ? { ...state.mainQueryBackup, sql, result: null, error: null }
          : state.mainQueryBackup;
        return { ...state, sql, sqlDraft: undefined, error: null, validationError: undefined, mainQueryBackup };
      } catch (error) {
        console.error('Error generating SQL:', error);
        return {
          ...state,
          sql: '',
          sqlDraft: undefined,
          error: error instanceof Error ? error.message : 'An error occurred while generating the query',
        };
      }
    }
    case UPDATE_SQL: {
      return {
        ...state,
        sql: action.payload,
        sqlDraft: action.payload,
        validationError: undefined,
      };
    }
    case ADD_RESULT_REJECTED: {
      return {
        ...state,
        error: action.payload,
        result: null,
        querying: false,
      };
    }
    case QUERYING: {
      return {
        ...state,
        querying: true,
      };
    }
    case UPDATE_VALIDITY: {
      return {
        ...state,
        queryValid: action.payload.isValid,
        validationError: action.payload.isValid ? undefined : action.payload.validationError,
      };
    }
    case ADD_SET: {
      const id = Math.max(-1, ...state.sets.map((set) => set.id)) + 1;
      const set = {
        id,
        type: 'union',
        color: randomColor({
          luminosity: 'bright',
        }),
        subquerySql: '',
        subqueryId: 0,
      };

      return {
        ...state,
        sets: [...state.sets, set],
      };
    }
    case UPDATE_SET: {
      return {
        ...state,
        sets: state.sets.map((set) => set.id === action.payload.id ? action.payload : set),
      };
    }
    case REMOVE_SET: {
      const filteredSets = state.sets.filter((set) => set.id !== action.payload.id);

      return {
        ...state,
        sets: filteredSets,
        ...(filteredSets.length === 0 ? { setResult: undefined, parenthesizedSetOperand: false } : {}),
      };
    }
    case UPDATE_SETS_ORDER: {
      return {
        ...state,
        sets: action.payload,
      };
    }
    default:
      return state;
  }
};

const dependencyAffectingActions = new Set<string>([
  ADD_CTE, REMOVE_CTE, CHANGE_QUERY_TYPE, SET_ACTIVE_QUERY, SET_ACTIVE_TAB, UPDATE_ACTIVE_CTE_FROM_CANVAS,
  IMPORT_QUERY_WORKSPACES, RESTORE_QUERY_WORKSPACE,
  ADD_COLUMN, UPDATE_COLUMN, REMOVE_COLUMN, UPDATE_COLUMN_FILTER,
  ADD_TABLE, UPDATE_TABLE, REMOVE_TABLE,
  ADD_JOIN, UPDATE_JOIN, UPDATE_JOIN_NEW_TABLE, REMOVE_JOIN,
  ADD_USING, UPDATE_USING, REMOVE_USING,
  ADD_SET, UPDATE_SET, REMOVE_SET,
  DELETE_QUERY, RESET_QUERY,
]);

export const queryReducer: Reducer<QueryType, QueryReducerAction> = (state = INITIAL_STATE, action) => {
  const next = reduceQuery(state, action);
  if (next === state || !dependencyAffectingActions.has(action.type)) return next;
  return {
    ...next,
    cteDependencyError: getActiveCteDependencyError(next) || undefined,
  };
};
