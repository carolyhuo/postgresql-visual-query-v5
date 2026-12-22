import React from 'react';
import { createTestStore, mountWithProviders } from '../utils/testRenderUtils';
import ResultTabs from '../../components/ResultTabs';
import DownloadCSVButton from '../../components/DownloadCSVButton';
import DownloadSQLButton from '../../components/DownloadSQLButton';
import { translations } from '../../utils/translations';

jest.mock('react-codemirror2', () => ({ UnControlled: () => null }));

describe('Component: ResultTabs', () => {
  let component;

  test('ResultTabs resndes with default props', () => {
    component = mountWithProviders(
      <ResultTabs previewRequestId={0} onReturnToEditor={jest.fn()} onApplySql={jest.fn()} applySqlFeedback={null} />,
    );

    expect(component).toMatchSnapshot();
  });

  test('shows query actions above the tabs for a new query, including when SQL floats', () => {
    const store = createTestStore({
      settings: { language: { code: 'eng' } },
      query: { tables: [], result: null },
    });
    component = mountWithProviders(
      <ResultTabs
        previewRequestId={0}
        onReturnToEditor={jest.fn()}
        onApplySql={jest.fn()}
        applySqlFeedback={null}
      />,
      { store },
    );

    expect(component.find(DownloadSQLButton)).toHaveLength(1);
    expect(component.find(DownloadCSVButton).find('button').prop('disabled')).toBe(true);
    const applySqlLabel = translations.eng.queryBuilder.applySqlToCanvas;
    const applyButton = component.find('button').filterWhere((button) => button.prop('aria-label') === applySqlLabel);
    const tabs = component.find('.nav-tabs');
    expect(applyButton).toHaveLength(1);
    expect(applyButton.getDOMNode().compareDocumentPosition(tabs.getDOMNode()) & 4).toBe(4);

    const floatLabel = translations.eng.queryBuilder.float;
    component
      .find('button')
      .filterWhere((button) => button.prop('aria-label') === floatLabel)
      .simulate('click');
    expect(component.find('button').filterWhere((button) => button.prop('aria-label') === applySqlLabel)).toHaveLength(1);
  });
});
