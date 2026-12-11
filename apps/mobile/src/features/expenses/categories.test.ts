import { categoryLabel, categoryOption } from './categories';

describe('categories', () => {
  it('finds a category whatever its capitals, as older expenses have them', () => {
    expect(categoryOption('food')?.label).toBe('Food & drink');
    expect(categoryOption(' Food ')?.label).toBe('Food & drink');
    expect(categoryOption('home')).toBeNull();
    expect(categoryOption('')).toBeNull();
    expect(categoryOption(null)).toBeNull();
  });

  it('names any category, and none when there is none', () => {
    expect(categoryLabel('travel')).toBe('Travel');
    expect(categoryLabel('home')).toBe('Home');
    expect(categoryLabel(' ')).toBeNull();
    expect(categoryLabel(undefined)).toBeNull();
  });
});
