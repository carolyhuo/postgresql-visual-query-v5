import { formatWindowOrderBy, parseWindowOrderBy } from '../../utils/windowOrderBy';

test('parses per-key direction and NULLS settings without splitting nested commas', () => {
  const sql = 'COALESCE(score, 0) DESC NULLS FIRST, (SELECT max(id) FROM events) ASC NULLS LAST';
  const keys = parseWindowOrderBy(sql);

  expect(keys).toEqual([
    { expression: 'COALESCE(score, 0)', direction: 'DESC', nulls: 'FIRST' },
    { expression: '(SELECT max(id) FROM events)', direction: 'ASC', nulls: 'LAST' },
  ]);
  expect(formatWindowOrderBy(keys)).toBe(sql);
});
test('keeps unsupported ordering syntax in the advanced SQL path', () => {
  expect(parseWindowOrderBy('score USING > NULLS FIRST')).toBeNull();
  expect(parseWindowOrderBy('score USING ~<~')).toBeNull();
  expect(parseWindowOrderBy('score NULLS')).toBeNull();
});

test('round-trips quoted identifiers and commas without interpreting quoted USING text', () => {
  const sql = '"comma,name" DESC NULLS FIRST, COALESCE("using", 0) ASC';
  const parsed = parseWindowOrderBy(sql);

  expect(parsed).toEqual([
    { expression: '"comma,name"', direction: 'DESC', nulls: 'FIRST' },
    { expression: 'COALESCE("using", 0)', direction: 'ASC', nulls: '' },
  ]);
  expect(formatWindowOrderBy(parsed)).toBe(sql);
});

test('parses an empty ordering as an empty list', () => {
  expect(parseWindowOrderBy('')).toEqual([]);
  expect(formatWindowOrderBy([])).toBe('');
});
