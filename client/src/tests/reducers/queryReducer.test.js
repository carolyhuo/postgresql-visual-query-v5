import { INITIAL_STATE, queryReducer } from '../../reducers/queryReducer';
import {
  ADD_CTE,
  CHANGE_QUERY_TYPE,
  REMOVE_COLUMN,
  REMOVE_CTE,
  REMOVE_JOIN,
  REMOVE_USING,
  SET_ACTIVE_TAB,
  UPDATE_ACTIVE_CTE_FROM_CANVAS,
  UPDATE_COLUMN,
  UPDATE_JOIN,
  UPDATE_USING,
  UPDATE_TABLE_POSITIONS,
} from '../../actions/queryActions';
import { createEmptyColumn } from '../../utils/columnUtils';

const outputCte = (alias = '') => ({
  id: 'source-id',
  name: 'source_cte',
  query: {
    ...INITIAL_STATE,
    id: -1,
    queryName: 'source_cte',
    columns: [{
      ...createEmptyColumn(),
      id: 1,
      column_name: 'population',
      column_name_original: 'population',
      column_alias: alias,
      display_in_query: true,
      table_id: 2,
    }],
  },
});

describe('query reducer', () => {
  test('reducer return initial state', () => {
    expect(queryReducer(undefined, {})).toEqual(INITIAL_STATE);
  });

  test('ADD_CTE creates an empty query attached to the main query', () => {
    const state = queryReducer(INITIAL_STATE, {
      type: ADD_CTE,
      payload: { id: 'cte-1', name: 'suured_linnad' },
    });

    expect(state.ctes).toHaveLength(1);
    expect(state.ctes[0]).toMatchObject({
      id: 'cte-1',
      name: 'suured_linnad',
      query: {
        queryName: 'suured_linnad',
        columns: [],
        tables: [],
        joins: [],
        sets: [],
        using: [],
        where: [],
      },
    });
  });

  test('REMOVE_CTE removes the selected CTE', () => {
    const stateWithCte = queryReducer(INITIAL_STATE, {
      type: ADD_CTE,
      payload: { id: 'cte-1', name: 'suured_linnad' },
    });
    const state = queryReducer(stateWithCte, { type: REMOVE_CTE, payload: 'cte-1' });

    expect(state.ctes).toEqual([]);
  });

  test('REMOVE_CTE removes its tables, selected columns, and joins from the main query', () => {
    const cteTable = {
      id: 4,
      table_name: 'suured_linnad',
      table_schema: '',
      table_type: 'CTE',
    };
    const cteColumn = {
      id: 5,
      table_id: 4,
      table_name: 'suured_linnad',
      table_schema: '',
    };
    const join = {
      id: 1,
      main_table: { id: 1, table_name: 'city' },
      conditions: [
        {
          id: 1,
          main_table: { id: 1, table_name: 'city' },
          secondary_table: cteTable,
        },
      ],
    };
    const cte = {
      id: 'cte-1',
      name: 'suured_linnad',
      query: { ...INITIAL_STATE, id: -1 },
    };
    const mainQuery = {
      ...INITIAL_STATE,
      tables: [{ id: 1, table_name: 'city', table_type: 'BASE TABLE' }, cteTable],
      columns: [cteColumn],
      joins: [join],
    };
    const state = {
      ...mainQuery,
      activeTab: 'main',
      ctes: [cte],
      mainQueryBackup: mainQuery,
    };

    const nextState = queryReducer(state, { type: REMOVE_CTE, payload: 'cte-1' });

    expect(nextState.tables).toEqual([{ id: 1, table_name: 'city', table_type: 'BASE TABLE' }]);
    expect(nextState.columns).toEqual([]);
    expect(nextState.joins).toEqual([]);
    expect(nextState.mainQueryBackup.tables).toEqual([
      { id: 1, table_name: 'city', table_type: 'BASE TABLE' },
    ]);
    expect(nextState.mainQueryBackup.columns).toEqual([]);
    expect(nextState.mainQueryBackup.joins).toEqual([]);
    expect(nextState.ctes).toEqual([]);
  });

  test('closing the active CTE returns to main and cleans its saved table references', () => {
    const cte = {
      id: 'cte-1',
      name: 'suured_linnad',
      query: { ...INITIAL_STATE, id: -1 },
    };
    const cteTable = {
      id: 2,
      table_name: 'suured_linnad',
      table_schema: '',
      table_type: 'CTE',
    };
    const state = {
      ...INITIAL_STATE,
      activeTab: 'cte-1',
      tables: [{ id: 7, table_name: 'city', table_type: 'BASE TABLE' }],
      ctes: [cte],
      mainQueryBackup: {
        ...INITIAL_STATE,
        tables: [cteTable],
        columns: [{ id: 1, table_id: 2, table_name: 'suured_linnad', table_schema: '' }],
      },
    };

    const nextState = queryReducer(state, { type: REMOVE_CTE, payload: 'cte-1' });

    expect(nextState.activeTab).toBe('main');
    expect(nextState.tables).toEqual([]);
    expect(nextState.columns).toEqual([]);
    expect(nextState.mainQueryBackup.tables).toEqual([]);
    expect(nextState.mainQueryBackup.columns).toEqual([]);
    expect(nextState.ctes).toEqual([]);
  });

  test('REMOVE_CTE cleans references from the active workspace and dependent CTE queries', () => {
    const removedTable = {
      id: 2,
      table_name: 'first_cte',
      table_schema: '',
      table_type: 'CTE',
    };
    const retainedTable = {
      id: 3,
      table_name: 'source_table',
      table_schema: 'public',
      table_type: 'BASE TABLE',
    };
    const activeCteQuery = {
      ...INITIAL_STATE,
      tables: [removedTable, retainedTable],
      columns: [
        { id: 1, table_id: removedTable.id, table_name: removedTable.table_name, table_schema: '' },
        { id: 2, table_id: retainedTable.id, table_name: retainedTable.table_name, table_schema: 'public' },
      ],
      joins: [],
      using: [
        {
          id: 1,
          main_table: retainedTable,
          conditions: [{ secondary_table: removedTable }],
        },
      ],
    };
    const state = {
      ...activeCteQuery,
      activeTab: 'cte-2',
      ctes: [
        { id: 'cte-1', name: 'first_cte', query: { ...INITIAL_STATE } },
        { id: 'cte-2', name: 'second_cte', query: activeCteQuery },
      ],
      mainQueryBackup: {
        ...INITIAL_STATE,
        tables: [removedTable],
        columns: [{ id: 3, table_id: removedTable.id, table_name: removedTable.table_name, table_schema: '' }],
      },
    };

    const nextState = queryReducer(state, { type: REMOVE_CTE, payload: 'cte-1' });

    expect(nextState.activeTab).toBe('cte-2');
    expect(nextState.tables).toEqual([retainedTable]);
    expect(nextState.columns).toEqual([activeCteQuery.columns[1]]);
    expect(nextState.using).toEqual([]);
    expect(nextState.mainQueryBackup.tables).toEqual([]);
    expect(nextState.mainQueryBackup.columns).toEqual([]);
    expect(nextState.ctes).toHaveLength(1);
    expect(nextState.ctes[0].query.tables).toEqual([retainedTable]);
    expect(nextState.ctes[0].query.columns).toEqual([activeCteQuery.columns[1]]);
    expect(() => queryReducer({ ...nextState, ctes: [{ id: 'cte-3', name: 'third_cte', query: {} }] }, {
      type: REMOVE_CTE,
      payload: 'cte-3',
    })).not.toThrow();
  });

  test('SET_ACTIVE_TAB saves the main query and loads the selected CTE workspace', () => {
    const mainTable = { id: 1, table_name: 'main_table' };
    const cteTable = { id: 2, table_name: 'cte_table' };
    const cte = {
      id: 'cte-1',
      name: 'cte_one',
      query: {
        ...INITIAL_STATE,
        id: -1,
        tables: [cteTable],
      },
    };
    const state = {
      ...INITIAL_STATE,
      tables: [mainTable],
      ctes: [cte],
    };

    const nextState = queryReducer(state, {
      type: SET_ACTIVE_TAB,
      payload: 'cte-1',
    });

    expect(nextState.activeTab).toBe('cte-1');
    expect(nextState.tables).toEqual([cteTable]);
    expect(nextState.id).toBe(state.id);
    expect(nextState.ctes).toHaveLength(1);
    expect(nextState.mainQueryBackup.tables).toEqual([mainTable]);
  });

  test('SET_ACTIVE_TAB saves CTE edits and restores the main query', () => {
    const cte = {
      id: 'cte-1',
      name: 'cte_one',
      query: {
        ...INITIAL_STATE,
        id: -1,
        tables: [{ id: 2, table_name: 'initial_cte_table' }],
      },
    };
    const state = {
      ...INITIAL_STATE,
      tables: [{ id: 1, table_name: 'main_table' }],
      ctes: [cte],
    };
    const cteState = queryReducer(state, {
      type: SET_ACTIVE_TAB,
      payload: 'cte-1',
    });

    const editedCteState = {
      ...cteState,
      tables: [{ id: 3, table_name: 'edited_cte_table' }],
      columns: [{ id: 1, column_name: 'edited_column' }],
    };

    const mainState = queryReducer(editedCteState, {
      type: SET_ACTIVE_TAB,
      payload: 'main',
    });
    const restoredCteState = queryReducer(mainState, {
      type: SET_ACTIVE_TAB,
      payload: 'cte-1',
    });

    expect(mainState.tables).toEqual([{ id: 1, table_name: 'main_table' }]);
    expect(restoredCteState.tables).toEqual([{ id: 3, table_name: 'edited_cte_table' }]);
    expect(restoredCteState.columns).toEqual([{ id: 1, column_name: 'edited_column' }]);
  });

  test('visual CTE alias edits are retained, identify dependent workspaces, and can be repaired', () => {
    const outputColumn = createEmptyColumn({
      id: 1,
      column_name: 'population',
      column_name_original: 'population',
      column_alias: '',
      display_in_query: true,
      table_id: 2,
      table_name: 'cities',
    });
    const dependentQuery = {
      ...INITIAL_STATE,
      queryName: 'Main Query',
      columns: [{ id: 1, table_id: 1, column_name: 'population', column_name_original: 'population' }],
      tables: [{
        id: 1,
        table_name: 'source_cte',
        table_schema: '',
        table_type: 'CTE',
        table_alias: '',
        columns: [{ column_name: 'population' }],
      }],
    };
    const sourceCte = {
      id: 'source-id',
      name: 'source_cte',
      query: { ...INITIAL_STATE, id: -1, queryName: 'source_cte', columns: [outputColumn] },
    };
    const initialState = {
      ...INITIAL_STATE,
      activeTab: sourceCte.id,
      ctes: [sourceCte],
      mainQueryBackup: dependentQuery,
      columns: [outputColumn],
    };
    const renamedColumn = { ...outputColumn, column_alias: 'renamed_population' };

    const edited = queryReducer(initialState, { type: 'UPDATE_COLUMN', payload: renamedColumn });
    expect(edited.columns[0].column_alias).toBe('renamed_population');
    expect(edited.cteDependencyError).toContain('still used in "Main Query"');

    const saved = queryReducer(edited, { type: SET_ACTIVE_TAB, payload: 'main' });
    expect(saved.ctes[0].query.columns[0].column_alias).toBe('renamed_population');
    expect(saved.cteDependencyError).toContain('still used in "Main"');

    const reopened = queryReducer(saved, { type: SET_ACTIVE_TAB, payload: sourceCte.id });
    const repaired = queryReducer(reopened, { type: 'UPDATE_COLUMN', payload: outputColumn });
    expect(repaired.cteDependencyError).toBeUndefined();
  });

  test('removing a visual CTE output retains the edit and reports a dependent CTE until restored', () => {
    const outputColumn = createEmptyColumn({
      id: 1,
      column_name: 'population',
      column_name_original: 'population',
      column_alias: '',
      display_in_query: true,
      table_id: 2,
      table_name: 'cities',
    });
    const dependentCte = {
      id: 'dependent-id',
      name: 'dependent_cte',
      query: {
        ...INITIAL_STATE,
        queryName: 'dependent_cte',
        columns: [{ id: 1, table_id: 1, column_name: 'population', column_name_original: 'population' }],
        tables: [{
          id: 1,
          table_name: 'source_cte',
          table_schema: '',
          table_type: 'CTE',
          table_alias: '',
          columns: [{ column_name: 'population' }],
        }],
      },
    };
    const sourceCte = {
      id: 'source-id',
      name: 'source_cte',
      query: { ...INITIAL_STATE, id: -1, queryName: 'source_cte', columns: [outputColumn] },
    };
    const initialState = {
      ...INITIAL_STATE,
      activeTab: sourceCte.id,
      ctes: [sourceCte, dependentCte],
      columns: [outputColumn],
    };

    const removed = queryReducer(initialState, { type: 'REMOVE_COLUMN', payload: outputColumn });
    expect(removed.columns).toEqual([]);
    expect(removed.cteDependencyError).toContain('still used in "dependent_cte"');

    const saved = queryReducer(removed, { type: SET_ACTIVE_TAB, payload: 'main' });
    expect(saved.ctes[0].query.columns).toEqual([]);
    expect(saved.cteDependencyError).toContain('still used in "dependent_cte"');

    const reopened = queryReducer(saved, { type: SET_ACTIVE_TAB, payload: sourceCte.id });
    const repaired = queryReducer(reopened, {
      type: 'ADD_COLUMN',
      payload: {
        table_id: 2,
        table_name: 'cities',
        table_schema: 'public',
        table_alias: '',
        column_name: 'population',
      },
    });
    expect(repaired.columns).toHaveLength(1);
    expect(repaired.cteDependencyError).toBeUndefined();
  });

  test('UPDATE_ACTIVE_CTE_FROM_CANVAS replaces only the active CTE workspace', () => {
    const mainQueryBackup = {
      ...INITIAL_STATE,
      tables: [{ id: 1, table_name: 'main_table' }],
    };
    const ctes = [
      {
        id: 'cte-1',
        name: 'first_cte',
        query: { ...INITIAL_STATE, id: -1, queryName: 'first_cte' },
      },
      {
        id: 'cte-2',
        name: 'second_cte',
        query: {
          ...INITIAL_STATE,
          id: -1,
          queryName: 'second_cte',
          tables: [{ id: 2, table_name: 'untouched_table' }],
        },
      },
    ];
    const state = {
      ...INITIAL_STATE,
      activeTab: 'cte-1',
      mainQueryBackup,
      ctes,
      tables: [{ id: 3, table_name: 'old_active_table' }],
    };
    const importedQuery = {
      ...INITIAL_STATE,
      id: -1,
      queryName: 'first_cte',
      tables: [{ id: 4, table_name: 'imported_table' }],
      columns: [{ id: 1, column_name: 'imported_column' }],
    };

    const nextState = queryReducer(state, {
      type: UPDATE_ACTIVE_CTE_FROM_CANVAS,
      payload: importedQuery,
    });

    expect(nextState.activeTab).toBe('cte-1');
    expect(nextState.tables).toEqual(importedQuery.tables);
    expect(nextState.columns).toEqual(importedQuery.columns);
    expect(nextState.ctes).toHaveLength(2);
    expect(nextState.ctes[0].query).toMatchObject({
      tables: importedQuery.tables,
      columns: importedQuery.columns,
      queryName: 'first_cte',
    });
    expect(nextState.ctes[1]).toEqual(ctes[1]);
    expect(nextState.mainQueryBackup.sql.replace(/\s+/g, ' ')).toBe(
      'WITH first_cte AS ( SELECT * FROM imported_table ), second_cte AS ( SELECT * FROM untouched_table ) SELECT * FROM main_table;',
    );
    expect({
      ...nextState.mainQueryBackup,
      sql: mainQueryBackup.sql,
    }).toEqual(mainQueryBackup);
  });

  test('SET_ACTIVE_TAB switches directly between CTE workspaces and preserves their state', () => {
    const cte1 = {
      id: 'cte-1',
      name: 'first_cte',
      query: {
        ...INITIAL_STATE,
        id: -1,
        queryName: 'first_cte',
        tables: [{ id: 1, table_name: 'first_table', position: { x: 125, y: 240 } }],
      },
    };
    const cte2 = {
      id: 'cte-2',
      name: 'second_cte',
      query: {
        queryName: 'second_cte',
        tables: [{ id: 2, table_name: 'second_table' }],
      },
    };
    const mainTable = { id: 3, table_name: 'main_table' };
    const initialState = {
      ...INITIAL_STATE,
      tables: [mainTable],
      ctes: [cte1, cte2],
    };
    const firstCteState = queryReducer(initialState, {
      type: SET_ACTIVE_TAB,
      payload: cte1.id,
    });
    const editedFirstCteState = {
      ...firstCteState,
      tables: [{ id: 4, table_name: 'edited_first_table', position: { x: 125, y: 240 } }],
      columns: [{ id: 5, column_name: 'first_output' }],
      joins: [{ id: 6, conditions: [] }],
    };

    const secondCteState = queryReducer(editedFirstCteState, {
      type: SET_ACTIVE_TAB,
      payload: cte2.id,
    });

    expect(secondCteState.activeTab).toBe(cte2.id);
    expect(secondCteState.tables).toEqual([{ id: 2, table_name: 'second_table' }]);
    expect(secondCteState.columns).toEqual([]);
    expect(secondCteState.joins).toEqual([]);
    expect(secondCteState.ctes.map(({ id }) => id)).toEqual([cte1.id, cte2.id]);
    expect(secondCteState.mainQueryBackup.tables).toEqual([mainTable]);
    expect(secondCteState.ctes[0].query).toMatchObject({
      tables: [{ id: 4, table_name: 'edited_first_table', position: { x: 125, y: 240 } }],
      columns: [{ id: 5, column_name: 'first_output' }],
      joins: [{ id: 6, conditions: [] }],
    });

    const returnToFirstByName = queryReducer(secondCteState, {
      type: SET_ACTIVE_TAB,
      payload: cte1.name,
    });
    expect(returnToFirstByName.activeTab).toBe(cte1.id);
    expect(returnToFirstByName.tables).toEqual([
      { id: 4, table_name: 'edited_first_table', position: { x: 125, y: 240 } },
    ]);
    expect(returnToFirstByName.columns).toEqual([{ id: 5, column_name: 'first_output' }]);
    expect(secondCteState.ctes[0].query.tables[0].position).toEqual({ x: 125, y: 240 });
    expect(secondCteState.ctes[0].query.tables[0]).not.toBe(cte1.query.tables[0]);
  });

  test('changing to a DML statement returns to main and removes CTE table references', () => {
    const cteTable = {
      id: 2,
      table_name: 'cte_one',
      table_schema: '',
      table_type: 'CTE',
    };
    const cte = {
      id: 'cte-1',
      name: 'cte_one',
      query: {
        ...INITIAL_STATE,
        id: -1,
        tables: [{ id: 3, table_name: 'source_table', table_type: 'BASE TABLE' }],
      },
    };
    const join = {
      id: 1,
      main_table: { id: 1, table_name: 'city', table_type: 'BASE TABLE' },
      conditions: [
        {
          id: 1,
          main_table: { id: 1, table_name: 'city', table_type: 'BASE TABLE' },
          secondary_table: cteTable,
        },
      ],
    };
    const state = {
      ...INITIAL_STATE,
      activeTab: 'cte-1',
      tables: [{ id: 3, table_name: 'editing_table', table_type: 'BASE TABLE' }],
      ctes: [cte],
      mainQueryBackup: {
        ...INITIAL_STATE,
        tables: [{ id: 1, table_name: 'city', table_type: 'BASE TABLE' }, cteTable],
        columns: [{ id: 4, table_id: 2, table_name: 'cte_one', table_schema: '' }],
        joins: [join],
      },
    };

    const nextState = queryReducer(state, {
      type: CHANGE_QUERY_TYPE,
      payload: 'UPDATE',
    });

    expect(nextState.queryType).toBe('UPDATE');
    expect(nextState.activeTab).toBe('main');
    expect(nextState.tables).toEqual([{ id: 1, table_name: 'city', table_type: 'BASE TABLE' }]);
    expect(nextState.columns).toEqual([]);
    expect(nextState.joins).toEqual([]);
    expect(nextState.mainQueryBackup.tables).toEqual([
      { id: 1, table_name: 'city', table_type: 'BASE TABLE' },
    ]);
    expect(nextState.mainQueryBackup.columns).toEqual([]);
    expect(nextState.mainQueryBackup.joins).toEqual([]);
    expect(nextState.ctes[0].query.tables).toEqual([
      { id: 3, table_name: 'editing_table', table_type: 'BASE TABLE' },
    ]);

    const restoredState = queryReducer(nextState, {
      type: CHANGE_QUERY_TYPE,
      payload: 'SELECT',
    });

    expect(restoredState.queryType).toBe('SELECT');
    expect(restoredState.activeTab).toBe('main');
    expect(restoredState.tables).toEqual([
      { id: 1, table_name: 'city', table_type: 'BASE TABLE' },
      cteTable,
    ]);
    expect(restoredState.columns).toEqual([{ id: 4, table_id: 2, table_name: 'cte_one', table_schema: '' }]);
    expect(restoredState.joins).toEqual([join]);
    expect(restoredState.selectStateBackup).toBeNull();
  });

  test('UPDATE_TABLE_POSITIONS persists canvas coordinates in query tables', () => {
    const table = { id: 3, table_name: 'city', position: { x: 0, y: 0 } };
    const state = { ...INITIAL_STATE, tables: [table] };

    const nextState = queryReducer(state, {
      type: UPDATE_TABLE_POSITIONS,
      payload: [{ id: 3, position: { x: 420, y: 180 } }],
    });

    expect(nextState.tables[0].position).toEqual({ x: 420, y: 180 });
    expect(state.tables[0].position).toEqual({ x: 0, y: 0 });
  });

  test('SET_ACTIVE_TAB supplies empty arrays for incomplete target CTE queries', () => {
    const state = {
      ...INITIAL_STATE,
      ctes: [{ id: 'cte-empty', name: 'empty_cte', query: { queryName: 'empty_cte' } }],
    };

    const nextState = queryReducer(state, {
      type: SET_ACTIVE_TAB,
      payload: 'cte-empty',
    });

    expect(nextState.activeTab).toBe('cte-empty');
    expect(nextState.tables).toEqual([]);
    expect(nextState.columns).toEqual([]);
    expect(nextState.joins).toEqual([]);
    expect(nextState.sets).toEqual([]);
    expect(nextState.using).toEqual([]);
    expect(nextState.where).toEqual([]);
  });

  test('SET_ACTIVE_TAB ignores the current or an unknown tab', () => {
    const state = { ...INITIAL_STATE, ctes: [] };

    expect(queryReducer(state, { type: SET_ACTIVE_TAB, payload: 'main' })).toBe(state);
    expect(queryReducer(state, { type: SET_ACTIVE_TAB, payload: 'missing-cte' })).toBe(state);
  });

  test('visual CTE output rename warns without changing dependent projections and clears on restore', () => {
    const cteColumn = {
      id: 1,
      table_id: 1,
      column_name: 'population',
      column_name_original: 'population',
      column_alias: '',
      display_in_query: true,
    };
    const cte = {
      id: 'source-id',
      name: 'source_cte',
      query: { ...INITIAL_STATE, id: -1, queryName: 'source_cte', columns: [cteColumn] },
    };
    const mainQueryBackup = {
      ...INITIAL_STATE,
      columns: [{ id: 2, table_id: 3, column_name: 'population', column_name_original: 'population' }],
      tables: [{
        id: 3,
        table_name: 'source_cte',
        table_schema: '',
        table_type: 'CTE',
        table_alias: '',
        columns: [{ id: 1, column_name: 'population' }],
      }],
    };
    const state = {
      ...cte.query,
      activeTab: cte.id,
      ctes: [cte],
      mainQueryBackup,
    };

    const renamed = queryReducer(state, {
      type: UPDATE_COLUMN,
      payload: { ...cteColumn, column_alias: 'renamed_population' },
    });

    expect(renamed.cteDependencyError).toContain('still used in "Main"');
    expect(renamed.mainQueryBackup.columns).toEqual(mainQueryBackup.columns);

    const restored = queryReducer(renamed, {
      type: UPDATE_COLUMN,
      payload: { ...renamed.columns[0], column_alias: '' },
    });
    expect(restored.cteDependencyError).toBeUndefined();
    expect(restored.mainQueryBackup.columns).toEqual(mainQueryBackup.columns);
  });

  test('removing a visual CTE output warns and preserves the dependent projection for repair', () => {
    const cteColumn = {
      id: 1,
      column_name: 'population',
      column_name_original: 'population',
      display_in_query: true,
    };
    const cte = {
      id: 'source-id',
      name: 'source_cte',
      query: { ...INITIAL_STATE, id: -1, queryName: 'source_cte', columns: [cteColumn] },
    };
    const mainColumn = { id: 2, table_id: 3, column_name: 'population', column_name_original: 'population' };
    const mainQueryBackup = {
      ...INITIAL_STATE,
      columns: [mainColumn],
      tables: [{
        id: 3,
        table_name: 'source_cte',
        table_schema: '',
        table_type: 'CTE',
        table_alias: '',
        columns: [{ id: 1, column_name: 'population' }],
      }],
    };
    const state = {
      ...cte.query,
      activeTab: cte.id,
      ctes: [cte],
      mainQueryBackup,
    };

    const removed = queryReducer(state, {
      type: REMOVE_COLUMN,
      payload: { table_id: cteColumn.table_id, id: cteColumn.id },
    });

    expect(removed.columns).toHaveLength(0);
    expect(removed.cteDependencyError).toContain('still used in "Main"');
    expect(removed.mainQueryBackup.columns).toEqual([mainColumn]);
  });

  test('clears dependency errors immediately after JOIN and UPDATE USING references are repaired', () => {
    const cteTable = {
      id: 8,
      table_name: 'source_cte',
      table_schema: '',
      table_type: 'CTE',
      table_alias: 'src',
      columns: [{ column_name: 'population' }],
    };
    const otherTable = { id: 9, table_name: 'other', table_schema: 'public', table_type: 'BASE TABLE', columns: [] };
    const join = {
      id: 0,
      type: 'inner',
      main_table: otherTable,
      conditions: [{
        id: 0,
        main_table: otherTable,
        main_column: 'id',
        secondary_table: cteTable,
        secondary_column: 'population',
      }],
    };
    const source = outputCte('renamed_population');
    const main = {
      ...INITIAL_STATE,
      queryName: 'Main Query',
      tables: [cteTable, otherTable],
      joins: [join],
      using: [{ id: 0, main_table: cteTable, conditions: [{ main_column: 'population' }] }],
    };
    const state = { ...main, ctes: [source], activeTab: 'main' };
    const invalid = queryReducer(state, { type: 'UPDATE_COLUMN', payload: { ...source.query.columns[0], column_alias: 'renamed_population' } });
    expect(invalid.cteDependencyError).toContain('still used');

    const fixedJoin = {
      ...join,
      conditions: [{ ...join.conditions[0], secondary_column: 'renamed_population' }],
    };
    const repairedJoin = queryReducer(invalid, { type: UPDATE_JOIN, payload: fixedJoin });
    expect(repairedJoin.cteDependencyError).toContain('still used');

    const fixedUsing = {
      ...repairedJoin.using[0],
      conditions: [{ main_column: 'renamed_population' }],
    };
    const repairedUsing = queryReducer(repairedJoin, {
      type: UPDATE_USING,
      payload: { newTable: false, using: fixedUsing },
    });
    expect(repairedUsing.cteDependencyError).toBeUndefined();
  });

  test('clears the dependency error as soon as a dependent projection is manually repaired', () => {
    const source = outputCte('renamed_population');
    const dependentColumn = {
      id: 3,
      table_id: 4,
      column_name: 'population',
      column_name_original: 'population',
    };
    const state = {
      ...INITIAL_STATE,
      activeTab: 'main',
      ctes: [source],
      columns: [dependentColumn],
      tables: [{
        id: 4,
        table_name: 'source_cte',
        table_schema: '',
        table_type: 'CTE',
        table_alias: '',
        columns: [{ column_name: 'population' }],
      }],
    };
    const invalid = queryReducer(state, { type: UPDATE_COLUMN, payload: dependentColumn });
    expect(invalid.cteDependencyError).toContain('still used');

    const repaired = queryReducer(invalid, {
      type: UPDATE_COLUMN,
      payload: {
        ...dependentColumn,
        column_name: 'renamed_population',
        column_name_original: 'renamed_population',
      },
    });
    expect(repaired.cteDependencyError).toBeUndefined();
  });

  test('clears a dependency error when its JOIN or USING reference is removed', () => {
    const cteTable = {
      id: 8,
      table_name: 'source_cte',
      table_schema: '',
      table_type: 'CTE',
      table_alias: '',
      columns: [{ column_name: 'population' }],
    };
    const source = outputCte('renamed_population');
    const main = {
      ...INITIAL_STATE,
      tables: [cteTable],
      joins: [{ id: 0, main_table: cteTable, conditions: [{
        id: 0, main_table: cteTable, main_column: 'population', secondary_table: cteTable, secondary_column: 'population',
      }] }],
      using: [{ id: 0, main_table: cteTable, conditions: [{ main_column: 'population' }] }],
    };
    const invalid = { ...main, ctes: [source] };
    expect(queryReducer(invalid, { type: UPDATE_COLUMN, payload: { ...source.query.columns[0] } }).cteDependencyError)
      .toContain('still used');

    const withoutJoin = queryReducer(invalid, { type: REMOVE_JOIN, payload: { id: 0 } });
    expect(withoutJoin.cteDependencyError).toContain('still used');
    const withoutUsing = queryReducer(withoutJoin, { type: REMOVE_USING, payload: { id: 0 } });
    expect(withoutUsing.cteDependencyError).toBeUndefined();
  });

  test('clears dependency errors after CTE removal and query-type cleanup', () => {
    const cteTable = {
      id: 8, table_name: 'source_cte', table_schema: '', table_type: 'CTE', table_alias: '',
      columns: [{ column_name: 'population' }],
    };
    const source = outputCte('renamed_population');
    const invalid = {
      ...INITIAL_STATE,
      tables: [cteTable],
      columns: [{ id: 1, table_id: cteTable.id, column_name: 'population', column_name_original: 'population' }],
      ctes: [source],
      cteDependencyError: 'stale dependency error',
    };

    const withoutCte = queryReducer(invalid, { type: REMOVE_CTE, payload: source.id });
    expect(withoutCte.cteDependencyError).toBeUndefined();
    expect(withoutCte.tables).toEqual([]);

    const changedType = queryReducer(invalid, { type: CHANGE_QUERY_TYPE, payload: 'UPDATE' });
    expect(changedType.cteDependencyError).toBeUndefined();
    expect(changedType.tables).toEqual([]);
  });

  test('ADD_RESULT_REJECTED adds query error to state', () => {
    const payload = {
      response: {
        data: {
          message: 'column room_id does not exist',
          code: '42703',
          position: '22',
        },
      },
    };

    const state = queryReducer(INITIAL_STATE, {
      type: 'ADD_RESULT_REJECTED',
      payload: payload.response.data,
    });

    expect(state).toEqual({
      ...INITIAL_STATE,
      error: payload.response.data,
    });
  });

  test('ADD_COLUMN add one column', () => {
    const column = {
      table_name: 'table_name',
      table_schema: 'table_schema',
      table_alias: 'table_alias',
      column_name: 'column_name',
    };

    const columnResult = createEmptyColumn({ ...column, id: 1, column_name_original: column.column_name });

    const state = queryReducer(INITIAL_STATE, {
      type: 'ADD_COLUMN',
      payload: column,
    });

    expect(state).toEqual({
      ...INITIAL_STATE,
      columns: [columnResult],
      lastColumnId: 1,
    });
  });

  test('ADD_COLUMN add two columns', () => {
    const column = {
      table_name: 'table_name',
      table_schema: 'table_schema',
      table_alias: 'table_alias',
      column_name: 'column_name',
    };

    const columnResult = createEmptyColumn({ ...column, id: 1, column_name_original: column.column_name });
    const columnResult2 = createEmptyColumn({
      ...column,
      id: 2,
      column_alias: 'column_name_1',
      column_name_original: column.column_name,
    });

    let state = queryReducer(INITIAL_STATE, {
      type: 'ADD_COLUMN',
      payload: column,
    });

    state = queryReducer(state, {
      type: 'ADD_COLUMN',
      payload: column,
    });

    expect(state).toEqual({
      ...INITIAL_STATE,
      columns: [columnResult, columnResult2],
      lastColumnId: 2,
    });
  });

  test('UPDATE_COLUMN updates column', () => {
    const column = {
      table_name: 'table_name',
      table_schema: 'table_schema',
      table_alias: '',
      column_name: 'column_name',
    };

    let state = {
      ...INITIAL_STATE,
      columns: [column],
    };

    column.table_alias = 'table_alias';

    state = queryReducer(state, {
      type: 'UPDATE_COLUMN',
      payload: column,
    });

    expect(state).toEqual({
      ...INITIAL_STATE,
      columns: [column],
    });
  });

  test('UPDATE_COLUMN does not update column with wrong schema', () => {
    const columnWithWrongSchema = {
      table_name: 'table_name',
      table_schema: 'table_schema2',
      table_alias: '',
      column_name: 'column_name',
    };

    const initialColumn = {
      column_aggregate: '',
      column_alias: '',
      column_distinct_on: false,
      column_filter: '',
      column_group_by: false,
      column_name: 'column_name',
      column_order: false,
      column_order_dir: true,
      display_in_query: true,
      column_filter_operand: '',
      filter_as_having: false,
      subquerySql: '',
      subqueryId: 0,
      id: 1,
      table_alias: 'table_alias',
      table_name: 'table_name',
      table_schema: 'table_schema',
    };

    let state = {
      ...INITIAL_STATE,
      columns: [initialColumn],
    };

    state = queryReducer(state, {
      type: 'UPDATE_COLUMN',
      payload: columnWithWrongSchema,
    });

    expect(state).toEqual({
      ...INITIAL_STATE,
      columns: [initialColumn],
    });
  });

  test('REMOVE_COLUMN remove column', () => {
    const column = {
      table_name: 'table_name',
      table_schema: 'table_schema',
      table_alias: '',
      column_name: 'column_name',
    };

    let state = {
      ...INITIAL_STATE,
      columns: [column],
    };

    state = queryReducer(state, {
      type: 'REMOVE_COLUMN',
      payload: column,
    });

    expect(state).toEqual({
      ...INITIAL_STATE,
      columns: [],
    });
  });

  test('REMOVE_COLUMN does not remove column with different schema', () => {
    const initialColumn = {
      column_aggregate: '',
      column_alias: '',
      column_distinct_on: false,
      column_filter: '',
      column_group_by: false,
      column_name: 'column_name',
      column_order: false,
      column_order_dir: true,
      display_in_query: true,
      column_filter_operand: '',
      filter_as_having: false,
      subquerySql: '',
      subqueryId: 0,
      id: 1,
      table_alias: 'table_alias',
      table_name: 'table_name',
      table_schema: 'table_schema',
    };
    const column2 = {
      table_name: 'table_name',
      table_schema: 'table_schema2',
      table_alias: '',
      column_name: 'column_name',
    };

    let state = {
      ...INITIAL_STATE,
      columns: [initialColumn],
    };

    state = queryReducer(state, {
      type: 'REMOVE_COLUMN',
      payload: column2,
    });

    expect(state).toEqual({
      ...INITIAL_STATE,
      columns: [initialColumn],
    });
  });

  test('UPDATE_COLUMNS_ORDER overwrites columns', () => {
    const columns = [
      {
        table_name: 'table_name',
        table_schema: 'table_schema',
        table_alias: '',
        column_name: 'column_name',
      },
      {
        table_name: 'table_name',
        table_schema: 'table_schema2',
        table_alias: '',
        column_name: 'column_name',
      },
    ];

    const columns2 = [
      {
        table_name: 'table_name',
        table_schema: 'table_schema2',
        table_alias: '',
        column_name: 'column_name',
      },
      {
        table_name: 'table_name',
        table_schema: 'table_schema',
        table_alias: '',
        column_name: 'column_name',
      },
    ];

    let state = {
      ...INITIAL_STATE,
      columns,
    };

    state = queryReducer(state, {
      type: 'UPDATE_COLUMNS_ORDER',
      payload: columns2,
    });

    expect(state).toEqual({
      ...INITIAL_STATE,
      columns: columns2,
    });
  });

  test('ADD_TABLE add one table', () => {
    const table = {
      table_name: 'table_name',
      table_schema: 'table_schema',
      table_alias: 'table_alias',
    };

    const resultTable = {
      id: 1,
      selectIndex: 0,
      table_alias: '',
      table_name: 'table_name',
      table_schema: 'table_schema',
    };

    const state = queryReducer(INITIAL_STATE, {
      type: 'ADD_TABLE',
      payload: table,
    });

    expect(state).toEqual({
      ...INITIAL_STATE,
      tables: [resultTable],
      lastTableId: 1,
    });
  });

  test('ADD_TABLE add two tables', () => {
    const table = {
      table_name: 'table_name',
      table_schema: 'table_schema',
      table_alias: 'table_alias',
    };

    const resultTable = {
      id: 1,
      selectIndex: 0,
      table_alias: '',
      table_name: 'table_name',
      table_schema: 'table_schema',
    };

    const resultTable2 = {
      id: 2,
      selectIndex: 1,
      table_alias: 'table_name_1',
      table_name: 'table_name',
      table_schema: 'table_schema',
    };

    let state = queryReducer(INITIAL_STATE, {
      type: 'ADD_TABLE',
      payload: table,
    });

    state = queryReducer(state, {
      type: 'ADD_TABLE',
      payload: table,
    });

    expect(state).toEqual({
      ...INITIAL_STATE,
      tables: [resultTable, resultTable2],
      lastTableId: 2,
    });
  });

  test('REMOVE_TABLE removes table', () => {
    const table = {
      table_name: 'table_name',
      table_schema: 'table_schema',
      table_alias: 'table_alias',
    };

    let state = {
      ...INITIAL_STATE,
      tables: [table],
    };

    state = queryReducer(state, {
      type: 'REMOVE_TABLE',
      payload: table,
    });

    expect(state).toEqual({
      ...INITIAL_STATE,
      tables: [],
    });
  });

  test('REMOVE_TABLE removes columns that are from table', () => {
    const table = {
      id: 1,
      table_alias: '',
      table_name: 'table_name',
      table_schema: 'table_schema',
    };

    const columns = [
      {
        table_name: 'table_name',
        table_schema: 'table_schema',
        table_alias: '',
        table_id: 1,
        column_name: 'column_name',
      },
      {
        table_name: 'table_name',
        table_schema: 'table_schema',
        table_alias: '',
        table_id: 1,
        column_name: 'column_name2',
      },
      {
        table_name: 'table_name2',
        table_schema: 'table_schema',
        table_alias: '',
        table_id: 2,
        column_name: 'column_name',
      },
    ];

    let state = {
      ...INITIAL_STATE,
      tables: [table],
      columns,
    };

    state = queryReducer(state, {
      type: 'REMOVE_TABLE',
      payload: table,
    });

    expect(state).toEqual({
      ...INITIAL_STATE,
      tables: [],
      columns: [{
        table_name: 'table_name2',
        table_schema: 'table_schema',
        table_alias: '',
        table_id: 2,
        column_name: 'column_name',
      }],
    });
  });

  test('REMOVE_TABLE removes join that contain', () => {
    const table = {
      id: 1,
      table_alias: '',
      table_name: 'table_name',
      table_schema: 'table_schema',
    };

    const joins = [
      {
        main_table: {
          table_name: 'table_name',
          table_schema: 'table_schema',
          table_alias: '',
          id: 1,
        },
        on: '',
      },
      {
        main_table: {
          table_name: 'table_name',
          table_schema: 'table_schema',
          table_alias: '',
          id: 1,
        },
        on: '',
      },
    ];

    let state = {
      ...INITIAL_STATE,
      tables: [table],
      joins,
    };

    state = queryReducer(state, {
      type: 'REMOVE_TABLE',
      payload: table,
    });

    expect(state).toEqual({
      ...INITIAL_STATE,
      tables: [],
      joins: [],
    });
  });

  test('UPDATE_TABLE updates table in table list', () => {
    const table = {
      table_name: 'table_name',
      table_schema: 'table_schema',
      table_alias: '',
    };

    const updatedTable = {
      table_name: 'table_name',
      table_schema: 'table_schema',
      table_alias: 'table_alias',
    };

    let state = {
      ...INITIAL_STATE,
      tables: [table],
    };

    state = queryReducer(state, {
      type: 'UPDATE_TABLE',
      payload: updatedTable,
    });

    expect(state).toEqual({
      ...INITIAL_STATE,
      tables: [updatedTable],
    });
  });

  test('UPDATE_TABLE updates table aliases in column list', () => {
    const table = {
      table_name: 'table_name',
      table_schema: 'table_schema',
      table_alias: '',
    };

    const updatedTable = {
      table_name: 'table_name',
      table_schema: 'table_schema',
      table_alias: 'table_alias',
    };

    const columns = [
      {
        table_name: 'table_name',
        table_schema: 'table_schema',
        table_alias: '',
        column_name: 'column_name',
      },
      {
        table_name: 'table_name',
        table_schema: 'table_schema',
        table_alias: '',
        column_name: 'column_name2',
      },
    ];

    const updatedColumns = [
      {
        table_name: 'table_name',
        table_schema: 'table_schema',
        table_alias: 'table_alias',
        column_name: 'column_name',
      },
      {
        table_name: 'table_name',
        table_schema: 'table_schema',
        table_alias: 'table_alias',
        column_name: 'column_name2',
      },
    ];

    let state = {
      ...INITIAL_STATE,
      tables: [table],
      columns,
    };

    state = queryReducer(state, {
      type: 'UPDATE_TABLE',
      payload: updatedTable,
    });

    expect(state).toEqual({
      ...INITIAL_STATE,
      tables: [updatedTable],
      columns: updatedColumns,
    });
  });

  test('UPDATE_TABLE updated table_alias in join list', () => {
    const table = {
      id: 1,
      table_alias: '',
      table_name: 'table_name',
      table_schema: 'table_schema',
    };

    const updatedTable = {
      id: 1,
      table_name: 'table_name',
      table_schema: 'table_schema',
      table_alias: 'table_alias',
    };

    const joins = [
      {
        id: 0,
        type: 'inner',
        color: '#FFFFFF',
        main_table: {
          id: 1,
          table_name: 'table_name',
          table_schema: 'table_schema',
          table_alias: '',
        },
        conditions: [],
      },
      {
        id: 1,
        type: 'inner',
        color: '#FFFFFF',
        main_table: {
          table_name: '',
          table_schema: '',
          table_alias: '',
        },
        conditions: [],
      },
    ];

    const updatedJoins = [
      {
        id: 0,
        type: 'inner',
        color: '#FFFFFF',
        main_table: {
          id: 1,
          table_name: 'table_name',
          table_schema: 'table_schema',
          table_alias: 'table_alias',
        },
        conditions: [],
      },
      {
        id: 1,
        type: 'inner',
        color: '#FFFFFF',
        main_table: {
          table_name: '',
          table_schema: '',
          table_alias: '',
        },
        conditions: [],
      },
    ];

    let state = {
      ...INITIAL_STATE,
      tables: [table],
      joins,
    };

    state = queryReducer(state, {
      type: 'UPDATE_TABLE',
      payload: updatedTable,
    });

    expect(state).toEqual({
      ...INITIAL_STATE,
      tables: [updatedTable],
      joins: updatedJoins,
    });
  });

  test('SWITCH_DISTINCT switches distinct', () => {
    let state = queryReducer(INITIAL_STATE, {
      type: 'SWITCH_DISTINCT',
    });

    expect(state).toEqual({
      ...INITIAL_STATE,
      distinct: true,
    });

    state = queryReducer(state, {
      type: 'SWITCH_DISTINCT',
    });

    expect(state).toEqual({
      ...INITIAL_STATE,
      distinct: false,
    });
  });

  test('ADD_FILTER_ROW add filter row', () => {

    let state = {
      ...INITIAL_STATE,
      columns: [{
        column_filters: [{
          id: 0,
          filter: '',
        },
      ],
      }]
    };

   state = queryReducer(state, {
      type: 'ADD_FILTER_ROW',
    });

    expect(state).toEqual({
      ...state,
      filterRows: 2,
      columns: [{
        column_filters: [{
          id: 0,
          filter: '',
        },
        {
          id: 1,
          filter: '',
        },
      ],
      }]
    });
  });

  test('REMOVE_FILTER_ROW removes filter row', () => {

    let state = {
      ...INITIAL_STATE,
      filterRows: 2,
      columns: [{
        column_filters: [{
          id: 0,
          filter: '',
        },
        {
          id: 1,
          filter: '',
        },
      ],
      }]
    };

   state = queryReducer(state, {
      type: 'REMOVE_FILTER_ROW',
    });

    expect(state).toEqual({
      ...state,
      filterRows: 1,
      columns: [{
        column_filters: [{
          id: 0,
          filter: '',
        },
      ],
      }]
    });
  });

  test('REMOVE_FILTER_ROW doesnt remove if one filter row', () => {

    let state = {
      ...INITIAL_STATE,
      columns: [{
        column_filters: [{
          id: 0,
          filter: '',
        },
      ],
      }]
    };

   state = queryReducer(state, {
      type: 'REMOVE_FILTER_ROW',
    });

    expect(state).toEqual({
      ...state,
      columns: [{
        column_filters: [{
          id: 0,
          filter: '',
        },
      ],
      }]
    });
  });

  test('UPDATE_COLUMN_FILTER updates filter', () => {

    let state = {
      ...INITIAL_STATE,
      columns: [{
        id: 0,
        column_filters: [{
          id: 0,
          filter: '',
        },
      ],
      }]
    };

   state = queryReducer(state, {
      type: 'UPDATE_COLUMN_FILTER',
      payload: {
        columnId: 0,
        filterId: 0,
        filter: 'new value',
      },
    });

    expect(state).toEqual({
      ...state,
      columns: [{
        id: 0,
        column_filters: [{
          id: 0,
          filter: 'new value',
        },
      ],
      }]
    });
  });

  test('UPDATE_COLUMN_FILTER updates correct filter', () => {
    let state = {
      ...INITIAL_STATE,
      columns: [
        {
          id: 0,
          column_filters: [{ id: 0, filter: '' }],
        },
        {
          id: 1,
          column_filters: [
            { id: 0, filter: '' },
            { id: 1, filter: '' },
          ],
        },
      ],
    };

   state = queryReducer(state, {
      type: 'UPDATE_COLUMN_FILTER',
      payload: {
        columnId: 1,
        filterId: 0,
        filter: 'new value',
      },
    });

    expect(state).toEqual({
      ...state,
      columns: [
        {
          id: 0,
          column_filters: [{ id: 0, filter: '' }],
        },
        {
          id: 1,
          column_filters: [
            { id: 0, filter: 'new value' },
            { id: 1, filter: '' },
          ],
        },
      ],
    });
  });

  test('ADD_ROWS add row', () => {

    let state = {
      ...INITIAL_STATE,
      columns: [{
        column_values: [{
          id: 0,
          value: 'DEFAULT',
        },
      ],
      }]
    };

   state = queryReducer(state, {
      type: 'ADD_ROWS',
    });

    expect(state).toEqual({
      ...state,
      rows: 2,
      columns: [{
        column_values: [{
          id: 0,
          value: 'DEFAULT',
        },
        {
          id: 1,
          value: 'DEFAULT',
        },
      ],
      }]
    });
  });

  test('ADD_ROWS adds correct default value row', () => {

    let state = {
      ...INITIAL_STATE,
      defaultValue: 'NULL',
      columns: [{
        column_values: [{
          id: 0,
          value: 'DEFAULT',
        },
      ],
      }]
    };

   state = queryReducer(state, {
      type: 'ADD_ROWS',
    });

    expect(state).toEqual({
      ...state,
      rows: 2,
      columns: [{
        column_values: [{
          id: 0,
          value: 'DEFAULT',
        },
        {
          id: 1,
          value: 'NULL',
        },
      ],
      }]
    });
  });

  test('REMOVE_ROWS remove row', () => {

    let state = {
      ...INITIAL_STATE,
      rows: 2,
      columns: [{
        column_values: [{
          id: 0,
          value: 'DEFAULT',
        },
        {
          id: 1,
          value: 'DEFAULT',
        }
      ],
      }]
    };

   state = queryReducer(state, {
      type: 'REMOVE_ROWS',
    });

    expect(state).toEqual({
      ...state,
      rows: 1,
      columns: [{
        column_values: [{
          id: 0,
          value: 'DEFAULT',
        },
      ],
      }]
    });
  });

  test('REMOVE_ROWS doesnt remove if only one row', () => {

    let state = {
      ...INITIAL_STATE,
      rows: 1,
      columns: [{
        column_values: [{
          id: 0,
          value: 'DEFAULT',
        },
      ],
      }]
    };

   state = queryReducer(state, {
      type: 'REMOVE_ROWS',
    });

    expect(state).toEqual({
      ...state,
      rows: 1,
      columns: [{
        column_values: [{
          id: 0,
          value: 'DEFAULT',
        },
      ],
      }]
    });
  });

  test('CHANGE_QUERY_TYPE changes query type', () => {
    let state = queryReducer(INITIAL_STATE, {
      type: 'CHANGE_QUERY_TYPE',
      payload: 'DELETE',
    });

    expect(state).toMatchObject({
      ...INITIAL_STATE,
      queryType: 'DELETE',
    });
    expect(state.selectStateBackup).toMatchObject({
      ...INITIAL_STATE,
      queryType: 'SELECT',
    });

    state = queryReducer(state, {
      type: 'CHANGE_QUERY_TYPE',
      payload: 'SELECT',
    });

    expect(state).toMatchObject({
      ...INITIAL_STATE,
      queryType: 'SELECT',
    });
    expect(state.selectStateBackup).toBeNull();
  });

  test('CHANGE_DEFAULT_VALUE changes default value', () => {

    let state = {
      ...INITIAL_STATE,
      defaultValue: 'DEFAULT',
    };

    state = queryReducer(state, {
      type: 'CHANGE_DEFAULT_VALUE',
    });

    expect(state).toEqual({
      ...INITIAL_STATE,
      defaultValue: 'NULL',
    });

    state = queryReducer(state, {
      type: 'CHANGE_DEFAULT_VALUE',
    });

    expect(state).toEqual({
      ...INITIAL_STATE,
      defaultValue: 'DEFAULT',
    });
  });

  test('SWITCH_RETURNING switches returning', () => {
    let state = queryReducer(INITIAL_STATE, {
      type: 'SWITCH_RETURNING',
    });

    expect(state).toEqual({
      ...INITIAL_STATE,
      returning: true,
    });

    state = queryReducer(state, {
      type: 'SWITCH_RETURNING',
    });

    expect(state).toEqual({
      ...INITIAL_STATE,
      returning: false,
    });
  });

  test('SWITCH_TIES switches with ties', () => {
    let state = queryReducer(INITIAL_STATE, {
      type: 'SWITCH_TIES',
    });

    expect(state).toEqual({
      ...INITIAL_STATE,
      withTies: true,
    });

    state = queryReducer(state, {
      type: 'SWITCH_TIES',
    });

    expect(state).toEqual({
      ...INITIAL_STATE,
      withTies: false,
    });
  });

  test('ADD_USING add using', () => {
    const state = queryReducer(INITIAL_STATE, {
      type: 'ADD_USING',
    });

    expect(state).toEqual({
      ...INITIAL_STATE,
      using: [{
        id: 0,
        main_table: {
          id: 0,
          table_name: '',
          table_schema: '',
          table_alias: '',
        },
        conditions: [],
      }],
    });
  });

test('ADD_USING add multiple using', () => {
    let state = queryReducer(INITIAL_STATE, {
      type: 'ADD_USING',
    });

    state = queryReducer(state, {
      type: 'ADD_USING',
    });

    expect(state).toEqual({
      ...INITIAL_STATE,
      using: [{
        id: 0,
        main_table: {
          id: 0,
          table_name: '',
          table_schema: '',
          table_alias: '',
        },
        conditions: [],
      }, {
        id: 1,
        main_table: {
          id: 0,
          table_name: '',
          table_schema: '',
          table_alias: '',
        },
        conditions: [],
      }],
    });
  });

  test('UPDATE_USING update using', () => {
    let state = {
      ...INITIAL_STATE,
      using: [{
        id: 0,
        main_table: {
          table_name: '',
          table_schema: '',
          table_alias: '',
          id: 0,
        }
      }],
    };

    const updatedUsing = {
      using: [{
        id: 0,
        main_table: {
          table_name: 'table_name',
          table_schema: 'table_schema',
          table_alias: '',
          id: 0,
        },
      }]
    };

    state = queryReducer(state, {
      type: 'UPDATE_USING',
      payload: updatedUsing,
    });

    expect(state).toEqual({
      ...INITIAL_STATE,
      using: [{
        id: 0,
        main_table: {
          table_name: '',
          table_schema: '',
          table_alias: '',
          id: 0,
        },
      }],
    });
  });

  test('ADD_JOIN add join', () => {
    const state = queryReducer(INITIAL_STATE, {
      type: 'ADD_JOIN',
      payload: { isDragAndDrop: true },
    });

    expect(state).toEqual({
      ...INITIAL_STATE,
      joins: [{
        id: 0,
        type: 'inner',
        color: state.joins[0].color,
        main_table: {
          table_name: '',
          table_schema: '',
          table_alias: '',
        },
        conditions: [],
      }],
    });
  });

  test('ADD_JOIN add multiple joins', () => {
    let state = queryReducer(INITIAL_STATE, {
      type: 'ADD_JOIN',
      payload: { isDragAndDrop: true },
    });

    state = queryReducer(state, {
      type: 'ADD_JOIN',
      payload: { isDragAndDrop: true },
    });

    expect(state).toEqual({
      ...INITIAL_STATE,
      joins: [{
        id: 0,
        type: 'inner',
        color: state.joins[0].color,
        main_table: {
          table_name: '',
          table_schema: '',
          table_alias: '',
        },
        conditions: [],
      }, {
        id: 1,
        type: 'inner',
        color: state.joins[1].color,
        main_table: {
          table_name: '',
          table_schema: '',
          table_alias: '',
        },
        conditions: [],
      }],
    });
  });

  test('UPDATE_JOIN update join', () => {
    let state = {
      ...INITIAL_STATE,
      joins: [{
        type: 'inner',
        main_table: {
          table_name: '',
          table_schema: '',
          table_alias: '',
        },
        conditions: [],
        id: 0,
      }],
    };

    const updatedJoin = {
      type: 'inner',
      main_table: {
        table_name: 'table_name',
        table_schema: 'table_schema',
        table_alias: '',
      },
      conditions: [],
      id: 0,
    };

    state = queryReducer(state, {
      type: 'UPDATE_JOIN',
      payload: updatedJoin,
    });

    expect(state).toEqual({
      ...INITIAL_STATE,
      joins: [updatedJoin],
    });
  });

  test('UPDATE_JOIN update join which does not exist', () => {
    let state = {
      ...INITIAL_STATE,
      joins: [{
        type: 'inner',
        main_table: {
          table_name: '',
          table_schema: '',
          table_alias: '',
        },
        conditions: [],
        id: 0,
      }],
    };

    const incorrectJoin = {
      type: 'inner',
      main_table: {
        table_name: 'table_name',
        table_schema: 'table_schema',
        table_alias: '',
      },
      conditions: [],
      id: 1,
    };

    state = queryReducer(state, {
      type: 'UPDATE_JOIN',
      payload: incorrectJoin,
    });

    expect(state).toEqual({
      ...INITIAL_STATE,
      joins: [{
        type: 'inner',
        main_table: {
          table_name: '',
          table_schema: '',
          table_alias: '',
        },
        conditions: [],
        id: 0,
      }],
    });
  });

  test('REMOVE_JOIN joins has one join', () => {
    const join = {
      type: 'inner',
      table_name: '',
      table_schema: '',
      table_alias: '',
      on: '',
      id: 0,
    };

    let state = {
      ...INITIAL_STATE,
      joins: [join],
    };

    state = queryReducer(state, {
      type: 'REMOVE_JOIN',
      payload: join,
    });

    expect(state).toEqual({
      ...INITIAL_STATE,
      joins: [],
    });
  });

  test('REMOVE_JOIN remove join wth correct id', () => {
    const join = {
      type: 'inner',
      table_name: '',
      table_schema: '',
      table_alias: '',
      on: '',
      id: 0,
    };

    const join2 = {
      type: 'inner',
      table_name: '',
      table_schema: '',
      table_alias: '',
      on: '',
      id: 1,
    };

    let state = {
      ...INITIAL_STATE,
      joins: [join, join2],
    };

    state = queryReducer(state, {
      type: 'REMOVE_JOIN',
      payload: join,
    });

    expect(state).toEqual({
      ...INITIAL_STATE,
      joins: [{ ...join2, id: 0 }],
    });
  });

  test('ADD_RESULT adds result', () => {
    const payload = {
      data: {
        result: 'result',
      },
    };

    const state = queryReducer(INITIAL_STATE, {
      type: 'ADD_RESULT_FULFILLED',
      payload: payload.data,
    });

    expect(state).toEqual({
      ...INITIAL_STATE,
      result: payload.data,
    });
  });

  test('UPDATE_JOINS_ORDER replaces old joins', () => {
    const joins = [{
      type: 'inner',
      table_name: '',
      table_schema: '',
      table_alias: '',
      on: '',
      id: 0,
    }, {
      type: 'inner',
      table_name: '',
      table_schema: '',
      table_alias: '',
      on: '',
      id: 1,
    }];

    const updatedJoins = [{
      type: 'inner',
      table_name: '',
      table_schema: '',
      table_alias: '',
      on: '',
      id: 1,
    }, {
      type: 'inner',
      table_name: '',
      table_schema: '',
      table_alias: '',
      on: '',
      id: 0,
    }];

    let state = {
      ...INITIAL_STATE,
      joins,
    };

    state = queryReducer(state, {
      type: 'UPDATE_JOINS_ORDER',
      payload: updatedJoins,
    });

    expect(state).toEqual({
      ...INITIAL_STATE,
      joins: updatedJoins,
    });
  });

  test('DELETE_QUERY deletes whole query', () => {
    let state = {
      columns: [{ column: 'column' }],
      tables: [{ table: 'table' }],
      distinct: true,
      sql: 'SELECT',
      result: {},
      joins: [{ join: 'join' }],
      error: {},
    };

    state = queryReducer(state, {
      type: 'DELETE_QUERY',
    });

    expect(state).toEqual(INITIAL_STATE);
  });

  test('UPDATE_COLUMN_OPERAND updates column filter operand', () => {
    const column = {
      id: 1,
      column_filter_operand: 'AND',
    };

    let state = {
      ...INITIAL_STATE,
      columns: [column],
    };

    column.column_filter_operand = 'OR';

    state = queryReducer(state, {
      type: 'UPDATE_COLUMN_OPERAND',
      payload: { operand: column.column_filter_operand, id: column.id },
    });

    expect(state).toEqual({
      ...INITIAL_STATE,
      columns: [column],
    });
  });

  test('UPDATE_SQL records editor SQL as a draft', () => {
    const sql = 'SELECT\n * from test1';
    const updatedSql = 'SELECT\n id from test2';

    let state = {
      ...INITIAL_STATE,
      sql,
    };

    state = queryReducer(state, {
      type: 'UPDATE_SQL',
      payload: updatedSql,
    });

    expect(state).toEqual({ ...INITIAL_STATE, sql: updatedSql, sqlDraft: updatedSql });
  });

  test('SET_ACTIVE_QUERY sets new active query', () => {
    const query = {
      id: 0,
      queryName: 'Main',
    };

    const newQuery = {
      id: 1,
      queryName: 'Query1',
    };

    let state = {
      ...INITIAL_STATE,
      ...query,
    };

    state = queryReducer(state, {
      type: 'SET_ACTIVE_QUERY',
      payload: newQuery,
    });

    expect(state).toEqual({ ...INITIAL_STATE, ...newQuery });
  });

  test('SWITCH_LIMIT switches limit value', () => {
    let state = queryReducer(INITIAL_STATE, {
      type: 'SWITCH_LIMIT',
    });

    expect(state).toEqual({
      ...INITIAL_STATE,
      limit: true,
    });

    state = queryReducer(state, {
      type: 'SWITCH_LIMIT',
    });

    expect(state).toEqual({
      ...INITIAL_STATE,
      limit: false,
    });
  });

  test('SET_LIMIT_VALUE sets limit value', () => {
    const limitValue = 0;
    const updatedLimitValue = 45;

    let state = {
      ...INITIAL_STATE,
      limitValue,
    };

    state = queryReducer(state, {
      type: 'SET_LIMIT_VALUE',
      payload: updatedLimitValue,
    });

    expect(state).toEqual({ ...INITIAL_STATE, limitValue: updatedLimitValue });
  });

  test('UPDATE_VALIDITY updates validity of the query', () => {
    const queryValid = false;
    const newQueryValid = true;

    let state = {
      ...INITIAL_STATE,
      queryValid,
    };

    state = queryReducer(state, {
      type: 'UPDATE_VALIDITY',
      payload: { isValid: newQueryValid },
    });

    expect(state).toEqual({ ...INITIAL_STATE, queryValid: newQueryValid });
  });

  test('ADD_SET adds new set', () => {
    const state = queryReducer(INITIAL_STATE, {
      type: 'ADD_SET',
    });

    expect(state).toEqual({
      ...INITIAL_STATE,
      sets: [{
        id: 0,
        type: 'union',
        color: state.sets[0].color,
        subquerySql: '',
        subqueryId: 0,
      }],
    });
  });

  test('ADD_SET adds multiple sets', () => {
    let state = queryReducer(INITIAL_STATE, {
      type: 'ADD_SET',
    });

    state = queryReducer(state, {
      type: 'ADD_SET',
    });

    expect(state).toEqual({
      ...INITIAL_STATE,
      sets: [{
        id: 0,
        type: 'union',
        color: state.sets[0].color,
        subquerySql: '',
        subqueryId: 0,
      },
      {
        id: 1,
        type: 'union',
        color: state.sets[1].color,
        subquerySql: '',
        subqueryId: 0,
      }],
    });
  });

  test('UPDATE_SET updates sets', () => {
    let state = {
      ...INITIAL_STATE,
      sets: [{
        id: 0,
        type: 'union',
      }],
    };

    const updatedSet = {
      id: 0,
      type: 'intersect',
    };

    state = queryReducer(state, {
      type: 'UPDATE_SET',
      payload: updatedSet,
    });

    expect(state).toEqual({
      ...INITIAL_STATE,
      sets: [updatedSet],
    });
  });

  test('REMOVE_SET remove set wth correct id', () => {
    const set = {
      id: 0,
      type: 'union',
    };

    const set2 = {
      id: 1,
      type: 'intersect',
    };

    let state = {
      ...INITIAL_STATE,
      sets: [set, set2],
    };

    state = queryReducer(state, {
      type: 'REMOVE_SET',
      payload: set,
    });

    expect(state).toEqual({
      ...INITIAL_STATE,
      sets: [set2],
    });
  });

  test('UPDATE_SETS_ORDER updates sets order', () => {
    const sets = [{
      id: 0,
      type: 'union',
    }, {
      id: 1,
      type: 'unionall',
    }];

    const updatedSets = [{
      id: 1,
      type: 'unionall',
    }, {
      id: 0,
      type: 'union',
    }];

    let state = {
      ...INITIAL_STATE,
      sets,
    };

    state = queryReducer(state, {
      type: 'UPDATE_SETS_ORDER',
      payload: updatedSets,
    });

    expect(state).toEqual({
      ...INITIAL_STATE,
      sets: updatedSets,
    });
  });
});
