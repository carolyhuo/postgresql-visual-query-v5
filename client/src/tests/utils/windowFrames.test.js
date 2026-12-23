import {
  formatStructuredRowsFrame,
  hasIncompleteVisualWindowFrame,
  hasWindowFrame,
  isValidAdvancedWindowFrame,
  parseStructuredRowsFrame,
} from '../../utils/windowFrames';

const query = (columns = [], ctes = [], tables = [], sets = []) => ({ columns, ctes, tables, sets });

test('finds an incomplete visual frame on the active query', () => {
  expect(hasIncompleteVisualWindowFrame(query([{ is_window_function: true, window_frame_invalid: true }]))).toBe(true);
  expect(hasIncompleteVisualWindowFrame(query([{ is_window_function: true, window_frame_invalid: false }]))).toBe(false);
});
test('checks nested CTEs, derived queries, and set operands', () => {
  const invalid = query([{ is_window_function: true, window_frame_invalid: true }]);
  expect(hasIncompleteVisualWindowFrame(query([], [{ query: invalid }]))).toBe(true);
  expect(hasIncompleteVisualWindowFrame(query([], [], [{ derivedQuery: invalid }]))).toBe(true);
  expect(hasIncompleteVisualWindowFrame(query([], [], [], [{ query: invalid }]))).toBe(true);
});

test.each([
  ['UNBOUNDED PRECEDING', '', 'ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW'],
  ['OFFSET PRECEDING', '2', 'ROWS BETWEEN 2 PRECEDING AND CURRENT ROW'],
])('formats the approved structured ROWS frame: %s', (start, offset, expected) => {
  expect(formatStructuredRowsFrame(start, offset)).toBe(expected);
  expect(parseStructuredRowsFrame(expected)).not.toBeNull();
});

test('does not invent boundaries for an incomplete structured frame', () => {
  expect(formatStructuredRowsFrame('OFFSET PRECEDING', '')).toBe('');
  expect(formatStructuredRowsFrame('OFFSET PRECEDING', '0')).toBe('');
});

test('detects imported frame text so generated SQL receives strict parser validation', () => {
  expect(hasWindowFrame(query([{ is_window_function: true, window_frame: 'RANGE BETWEEN 1 PRECEDING AND CURRENT ROW' }]))).toBe(true);
  expect(hasWindowFrame(query([{ is_window_function: true, window_frame: 'GROUPS BETWEEN 1 PRECEDING AND CURRENT ROW' }]))).toBe(true);
});

test('validates advanced frame syntax without rejecting supported imported frame types', () => {
  expect(isValidAdvancedWindowFrame('ROWS BETWEEN')).toBe(false);
  expect(isValidAdvancedWindowFrame('RANGE BETWEEN 1 PRECEDING AND CURRENT ROW')).toBe(true);
  expect(isValidAdvancedWindowFrame('GROUPS BETWEEN 1 PRECEDING AND CURRENT ROW')).toBe(true);
  expect(isValidAdvancedWindowFrame('')).toBe(true);
});
