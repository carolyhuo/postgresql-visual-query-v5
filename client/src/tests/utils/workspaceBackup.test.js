import { INITIAL_STATE, queryReducer } from '../../reducers/queryReducer';
import { setActiveTab, updateSql } from '../../actions/queryActions';
import { restoreQueryWorkspace } from '../../actions/queriesActions';
import {
  captureWorkspace, getSavedWorkspaces, getSavedWorkspace, hasUnsavedWorkspace, readWorkspaceFile, saveWorkspace,
} from '../../utils/workspaceBackup';
import { hasIncompleteVisualWindowFrame } from '../../utils/windowFrames';

const state = (query = INITIAL_STATE, queries = []) => ({
  query, queries, host: { database: 'world', user: 'test' },
});

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

test('detects editor-only drafts and recognizes a saved set of workspaces independently of the selected tab', () => {
  expect(hasUnsavedWorkspace(captureWorkspace(state({ ...INITIAL_STATE, sql: 'SELECT;' })))).toBe(false);
  const draft = queryReducer(INITIAL_STATE, updateSql('SELECT 42 AS raw_draft;'));
  const second = { ...INITIAL_STATE, id: 1, queryName: 'Another', sql: 'SELECT 56;' };
  const backup = captureWorkspace(state(draft, [second]));
  expect(hasUnsavedWorkspace(backup)).toBe(true);
  saveWorkspace(backup, 'Saved workspace');
  expect(hasUnsavedWorkspace(captureWorkspace(state(second, [draft])))).toBe(false);
  expect(hasUnsavedWorkspace(captureWorkspace(state(queryReducer(draft, updateSql('SELECT 43;')), [second])))).toBe(true);
});

test('keeps distinct editor drafts on main and intermediate tabs', () => {
  let query = { ...INITIAL_STATE, ctes: [{ id: 'sample', name: 'sample', query: INITIAL_STATE }] };
  query = queryReducer(query, updateSql('SELECT 11;'));
  query = queryReducer(query, setActiveTab('sample'));
  expect(query.sqlDraft).toBeUndefined();
  query = queryReducer(query, updateSql('SELECT 22;'));
  query = queryReducer(query, setActiveTab('main'));
  expect(query.sqlDraft).toBe('SELECT 11;');
  expect(query.ctes[0].query.sqlDraft).toBe('SELECT 22;');
});

test('retains the previous save when updating the index fails', () => {
  const first = captureWorkspace(state());
  saveWorkspace(first, 'Example');
  const [entry] = getSavedWorkspaces();
  const setItem = Storage.prototype.setItem;
  const failingIndex = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(function set(key, value) {
    if (key === 'savedQueries') throw new Error('Storage full');
    setItem.call(this, key, value);
  });
  try {
    expect(() => saveWorkspace(captureWorkspace(state({ ...INITIAL_STATE, sql: 'SELECT 88;' })), 'Example', entry.key))
      .toThrow('Storage full');
  } finally {
    failingIndex.mockRestore();
  }
  expect(getSavedWorkspaces()).toEqual([entry]);
  expect(getSavedWorkspace(entry.key)).toEqual(first);
  expect(localStorage.length).toBe(2);
});

test('loads a portable workspace with its raw SQL and per-tab layout', async () => {
  const draft = queryReducer(INITIAL_STATE, updateSql('SELECT 7 AS from_file;'));
  sessionStorage.setItem('flow-state-0-main', JSON.stringify({ nodes: [], viewport: { x: 4, y: 2, zoom: 1 } }));
  const backup = captureWorkspace(state(draft));
  const imported = await readWorkspaceFile({ text: async () => JSON.stringify(backup) });
  expect(imported).toEqual(backup);
  await expect(readWorkspaceFile({ text: async () => '{}' })).rejects.toThrow('Invalid workspace file');
});

test('persists an incomplete window frame and clears its execution restriction after repair', async () => {
  const invalidQuery = {
    ...INITIAL_STATE,
    id: 12,
    queryName: 'Incomplete frame',
    columns: [{
      id: 12,
      is_window_function: true,
      window_frame: '',
      window_frame_invalid: true,
    }],
  };
  const backup = captureWorkspace(state(invalidQuery));
  saveWorkspace(backup, 'Incomplete frame');
  const saved = getSavedWorkspace(getSavedWorkspaces()[0].key);
  const imported = await readWorkspaceFile({ text: async () => JSON.stringify(saved) });
  const restored = queryReducer(INITIAL_STATE, restoreQueryWorkspace(imported.activeQuery, imported.allQueries));

  expect(restored.columns[0].window_frame_invalid).toBe(true);
  expect(hasIncompleteVisualWindowFrame(restored)).toBe(true);

  const repaired = queryReducer(restored, {
    type: 'UPDATE_COLUMN',
    payload: {
      ...restored.columns[0],
      window_frame: 'ROWS BETWEEN 2 PRECEDING AND CURRENT ROW',
      window_frame_invalid: false,
    },
  });
  expect(repaired.columns[0].window_frame_invalid).toBe(false);
  expect(hasIncompleteVisualWindowFrame(repaired)).toBe(false);
});
