import React from 'react';
import { act } from 'react-dom/test-utils';
import { createTestStore, mountWithProviders } from '../utils/testRenderUtils';
import LoadQueryButton from '../../components/LoadQueryButton';
import { captureWorkspace } from '../../utils/workspaceBackup';

jest.mock('@fortawesome/react-fontawesome', () => ({ FontAwesomeIcon: () => null }));

describe('Component: LoadQueryButton workspace file import', () => {
  let store;
  let component;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    store = createTestStore({
      host: { connected: true, database: 'world', user: 'test' },
      settings: { language: { code: 'eng' } },
    });
  });

  afterEach(() => {
    component?.unmount();
    component = undefined;
  });

  test('restores a JSON workspace through the workspace action', async () => {
    const currentState = store.getState();
    const backup = captureWorkspace({
      ...currentState,
      query: { ...currentState.query, id: 41, queryName: 'Portable JSON', sql: 'SELECT 7 AS from_json;' },
    });
    component = mountWithProviders(<LoadQueryButton />, { store });
    component.find('Button').first().simulate('click');
    component.update();
    const fileInput = component.find('Input').filterWhere((node) => node.prop('type') === 'file');
    expect(fileInput.prop('accept')).toBe('.json,application/json');

    const file = { name: 'workspace.json', text: async () => JSON.stringify(backup) };
    await act(async () => {
      await fileInput.prop('onChange')({ target: { files: [file], value: 'workspace.json' } });
    });
    component.update();
    component.find('Button').last().simulate('click');

    expect(store.getActions()).toContainEqual({
      type: 'RESTORE_QUERY_WORKSPACE',
      payload: { active: expect.objectContaining({ id: 41, sql: 'SELECT 7 AS from_json;' }), inactive: [] },
    });
    expect(store.getActions().some((action) => action.type === 'SET_ACTIVE_QUERY')).toBe(false);
  });

  test('rejects SQL text as a workspace file and does not restore it', async () => {
    component = mountWithProviders(<LoadQueryButton />, { store });
    component.find('Button').first().simulate('click');
    component.update();
    const fileInput = component.find('Input').filterWhere((node) => node.prop('type') === 'file');
    expect(fileInput.prop('accept')).toBe('.json,application/json');

    const file = { name: 'query.sql', text: async () => 'SELECT 7 AS from_sql;' };
    await act(async () => {
      await fileInput.prop('onChange')({ target: { files: [file], value: 'query.sql' } });
    });
    component.update();

    expect(component.text()).toContain('Failed to load query');
    expect(store.getActions().some((action) => action.type === 'RESTORE_QUERY_WORKSPACE')).toBe(false);
    expect(store.getActions().some((action) => action.type === 'SET_ACTIVE_QUERY')).toBe(false);
  });
});
