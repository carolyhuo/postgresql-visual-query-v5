import React from 'react';
import { mountWithProviders } from '../utils/testRenderUtils';
import ResultTabs from '../../components/ResultTabs';

jest.mock('react-codemirror2', () => ({ UnControlled: () => null }));

describe('Component: ResultTabs', () => {
  let component;

  test('ResultTabs resndes with default props', () => {
    component = mountWithProviders(
      <ResultTabs previewRequestId={0} onReturnToEditor={jest.fn()} />,
    );

    expect(component).toMatchSnapshot();
  });
});
