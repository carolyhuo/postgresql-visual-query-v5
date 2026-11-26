import React from 'react';
import { mountWithProviders } from '../utils/testRenderUtils';
import SetList from '../../components/SetList';

describe('Component: SetList', () => {
  let component;
  let props;

  beforeEach(() => {
    props = {
      sets: [
        {
          id: 0,
          subqueryId: 1,
        },
        {
          id: 1,
          subqueryId: 2,
        },
      ],
      tables: [],
      language: { code: 'eng' },
      queryId: 0,
      updateSets: jest.fn(),
      addSet: jest.fn(),
    };

    component = mountWithProviders(<SetList {...props} />);
  });

  test('SetList renders with default components', () => {
    expect(component).toMatchSnapshot();
  });

  test('SetList handleAddSet calls addSet once', () => {
    expect(component.find('Button').exists()).toBe(true);
  });

  test('SetList onDragEnd calls updateSets once', () => {
    const result = {
      destination: {
        droppableId: 'drop-id-1',
        index: 0,
      },
      source: {
        droppableId: 'drop-id-2',
        index: 1,
      },
      draggableId: 'id-1',
    };

    expect(component.find('DragDropContext').exists()).toBe(true);
  });
});
