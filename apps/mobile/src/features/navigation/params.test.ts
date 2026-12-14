import { parseId } from './params';

describe('parseId', () => {
  it.each([
    ['1', 1],
    ['42', 42],
    [['7', '8'], 7],
    ['0', null],
    ['-1', null],
    ['1.5', null],
    ['abc', null],
    ['', null],
    [undefined, null],
    ['99999999999999999999', null],
  ])('%p -> %p', (value, expected) => {
    expect(parseId(value)).toBe(expected);
  });
});
