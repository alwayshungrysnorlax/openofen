import { expect, it } from 'vitest';
import de from '../../src/i18n/de.json';
import en from '../../src/i18n/en.json';

it('has the same keys in both languages and no empty text', () => {
  expect(Object.keys(en).sort()).toEqual(Object.keys(de).sort());
  for (const text of [...Object.values(de), ...Object.values(en)]) expect(text.trim()).not.toBe('');
});
