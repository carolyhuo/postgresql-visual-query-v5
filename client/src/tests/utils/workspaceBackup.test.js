import { INITIAL_STATE, queryReducer } from '../../reducers/queryReducer';
import { setActiveTab, updateSql } from '../../actions/queryActions';
import {
  captureWorkspace, getSavedWorkspaces, getSavedWorkspace, hasUnsavedWorkspace, readWorkspaceFile, saveWorkspace,
} from '../../utils/workspaceBackup';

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
