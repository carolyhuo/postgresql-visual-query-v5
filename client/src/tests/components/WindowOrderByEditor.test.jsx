import React from 'react';
import { mount } from 'enzyme';
import WindowOrderByEditor from '../../components/WindowOrderByEditor';

const labels = {
  add: 'Add sort key',
  expression: 'ORDER BY expression',
  direction: 'Direction',
  nulls: 'NULLS position',
  defaultNulls: 'Default',
  nullsFirst: 'First',
  nullsLast: 'Last',
  moveUp: 'Move up',
  moveDown: 'Move down',
  remove: 'Remove',
  editSql: 'Edit SQL',
  useControls: 'Use controls',
  edit: 'Edit ordering',
};

test('edits multiple window order keys independently and supports reordering and removal', () => {
  const onChange = jest.fn();
  const wrapper = mount(
    <WindowOrderByEditor
      value="population DESC NULLS FIRST, id ASC"
      disabled={false}
      labels={labels}
      onChange={onChange}
    />,
  );

  wrapper.find('button').first().simulate('click');
  expect(wrapper.find('input[aria-label="ORDER BY expression 1"]').prop('value')).toBe('population');
  expect(wrapper.find('input[aria-label="ORDER BY expression 2"]').prop('value')).toBe('id');

  wrapper.find('select[aria-label="Direction 2"]').simulate('change', { target: { value: 'DESC' } });
  expect(onChange).toHaveBeenLastCalledWith('population DESC NULLS FIRST, id DESC');

  wrapper.find('select[aria-label="NULLS position 2"]').simulate('change', { target: { value: 'LAST' } });
  expect(onChange).toHaveBeenLastCalledWith('population DESC NULLS FIRST, id DESC NULLS LAST');

  wrapper.find('button[aria-label="Move up 2"]').simulate('click');
  expect(onChange).toHaveBeenLastCalledWith('id DESC NULLS LAST, population DESC NULLS FIRST');

  wrapper.find('button[aria-label="Remove 1"]').simulate('click');
  expect(onChange).toHaveBeenLastCalledWith('population DESC NULLS FIRST');
  wrapper.unmount();
});

test('preserves custom USING operator ordering in advanced SQL mode', () => {
  const sql = 'score USING ~<~';
  const onChange = jest.fn();
  const wrapper = mount(
    <WindowOrderByEditor value={sql} disabled={false} labels={labels} onChange={onChange} />,
  );

  wrapper.find('button').first().simulate('click');
  const editor = wrapper.find(`input[aria-label="${labels.expression}"]`);
  expect(editor.prop('value')).toBe(sql);
  expect(wrapper.find(`button[aria-label="${labels.useControls}"]`).prop('disabled')).toBe(true);
  expect(onChange).not.toHaveBeenCalled();
  wrapper.unmount();
});
