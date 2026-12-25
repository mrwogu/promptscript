import { splitToolList, textField, textList, type Value } from '@promptscript/core';

export { textField, textList } from '@promptscript/core';

/**
 * The names in a field that lists them: a list, one string or text block, or the
 * keys of an object.
 */
export function nameList(value: Value | undefined): string[] {
  if (Array.isArray(value)) {
    return textList(value).filter((name) => name !== '');
  }
  const text = textField(value);
  if (text !== undefined) return splitToolList(text);
  return value !== null && typeof value === 'object' ? Object.keys(value) : [];
}
