import React from 'react';
import { mount } from 'enzyme';
import { Provider } from 'react-redux';
import configureMockStore from 'redux-mock-store';
import { MemoryRouter } from 'react-router-dom';
import thunk from 'redux-thunk';
import { DragDropContext, Droppable } from 'react-beautiful-dnd';
import rootReducer from '../../reducers';

const makeMockStore = configureMockStore([thunk]);
const defaultState = rootReducer(undefined, { type: '@@test/INIT' });

export const createTestStore = (initialState = {}) =>
  makeMockStore({
    ...defaultState,
    ...initialState,
    database: { ...defaultState.database, ...initialState.database },
    host: { ...defaultState.host, ...initialState.host },
    query: { ...defaultState.query, ...initialState.query },
    queries: initialState.queries || defaultState.queries,
    settings: { ...defaultState.settings, ...initialState.settings },
    tableView: { ...defaultState.tableView, ...initialState.tableView },
  });

const TestProviders = ({ children, store, withDragDropContext }) => (
  <Provider store={store}>
    <MemoryRouter>
      {withDragDropContext ? (
        <DragDropContext onDragEnd={() => {}}>
          <Droppable droppableId="test-droppable">
            {(provided) => (
              <div ref={provided.innerRef} {...provided.droppableProps}>
                {children}
                {provided.placeholder}
              </div>
            )}
          </Droppable>
        </DragDropContext>
      ) : (
        children
      )}
    </MemoryRouter>
  </Provider>
);

export const mountWithProviders = (element, { initialState, store, withDragDropContext = false, ...options } = {}) => {
  const testStore = store || createTestStore(initialState);

  return mount(
    <TestProviders store={testStore} withDragDropContext={withDragDropContext}>
      {element}
    </TestProviders>,
    options,
  );
};

export const withProviders = (element, { initialState, store, withDragDropContext = false } = {}) => (
  <TestProviders store={store || createTestStore(initialState)} withDragDropContext={withDragDropContext}>
    {element}
  </TestProviders>
);
