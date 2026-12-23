import React from 'react';
import { mount } from 'enzyme';
import WindowFrameEditor from '../../components/WindowFrameEditor';

const labels = {
  edit: 'Edit window frame',
  frame: 'Window frame',
  startBound: 'Starting bound',
  chooseBound: 'Choose a starting bound',
  unboundedPreceding: 'Unbounded preceding',
  offsetPreceding: 'Offset preceding',
  offset: 'Preceding row count',
  currentRow: 'End bound: CURRENT ROW',
  clear: 'Clear frame',
  editSql: 'Edit frame SQL',
  advanced: 'Advanced expression',
  invalid: 'Complete or correct the window frame, or clear it before running the query.',
};

test('allows an incomplete visual frame, reports it, and emits the two approved ROWS frames', () => {
  const onChange = jest.fn();
  const wrapper = mount(
    <WindowFrameEditor value="" invalid={false} disabled={false} labels={labels} onChange={onChange} />,
  );

  wrapper.find('button').first().simulate('click');
  wrapper.find('select#window-frame-start').simulate('change', { target: { value: 'OFFSET PRECEDING' } });
  expect(onChange).toHaveBeenLastCalledWith('', true);
  expect(wrapper.find('[role="alert"]').text()).toContain(labels.invalid);

  wrapper.find('input#window-frame-offset').simulate('change', { target: { value: '2' } });
  expect(onChange).toHaveBeenLastCalledWith('ROWS BETWEEN 2 PRECEDING AND CURRENT ROW', false);

  wrapper.find('select#window-frame-start').simulate('change', { target: { value: 'UNBOUNDED PRECEDING' } });
  expect(onChange).toHaveBeenLastCalledWith('ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW', false);
  wrapper.unmount();
});
test('keeps imported RANGE and GROUPS expressions in the advanced text editor', () => {
  const imported = 'GROUPS BETWEEN 1 PRECEDING AND CURRENT ROW';
  const wrapper = mount(
    <WindowFrameEditor value={imported} invalid={false} disabled={false} labels={labels} onChange={jest.fn()} />,
  );

  wrapper.find('button').first().simulate('click');
  expect(wrapper.find('input[aria-label="Window frame"]').prop('value')).toBe(imported);
  wrapper.unmount();
});

test('marks malformed advanced frame text invalid and clears the flag after repair', () => {
  const onChange = jest.fn();
  const wrapper = mount(
    <WindowFrameEditor value="ROWS BETWEEN" invalid={false} disabled={false} labels={labels} onChange={onChange} />,
  );

  wrapper.find('button').first().simulate('click');
  const input = wrapper.find('input[aria-label="Window frame"]');
  input.simulate('blur');
  expect(onChange).toHaveBeenLastCalledWith('ROWS BETWEEN', true);
  expect(wrapper.find('[role="alert"]').text()).toContain(labels.invalid);

  input.simulate('change', { target: { value: 'ROWS BETWEEN 2 PRECEDING AND CURRENT ROW' } });
  input.simulate('blur');
  expect(onChange).toHaveBeenLastCalledWith('ROWS BETWEEN 2 PRECEDING AND CURRENT ROW', false);
  wrapper.unmount();
});
