import React from 'react';
import { mountWithProviders } from '../utils/testRenderUtils';
import DownloadSQLButton from '../../components/DownloadSQLButton';

describe('Component: DownloadSQLButton', () => {
  let component;

  test('DownloadSQLButton renders with default props', () => {
    component = mountWithProviders(<DownloadSQLButton />);

    expect(component).toMatchSnapshot();
  });

  test('DownloadSQLButton creates a downloadable SQL file on click', () => {
    const createObjectURL = jest.fn(() => 'blob:test');
    const appendChild = jest.spyOn(document.body, 'appendChild');
    const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    global.URL.createObjectURL = createObjectURL;
    component = mountWithProviders(<DownloadSQLButton />);

    component.find('Button').simulate('click');

    expect(createObjectURL).toHaveBeenCalled();
    expect(appendChild).toHaveBeenCalledWith(expect.objectContaining({ download: 'select_query.sql' }));
    expect(click).toHaveBeenCalled();
    appendChild.mockRestore();
    click.mockRestore();
  });
});
