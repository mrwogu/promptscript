import { describe, expect, it } from 'vitest';
import { parse } from '../index.js';

describe('meta params with a type which parameters do not have', () => {
  it.each([
    ['a range', '{ x: range(1..5) }'],
    ['an object', '{ x: { a: "b" } }'],
    ['a value', '{ x: "y", z: string }'],
  ])('reports %s', (_name, params) => {
    const result = parse(`@meta { id: "t" params: ${params} }`);

    expect(result.errors.map((error) => error.message)).toEqual([
      'Parameter "x" needs one of the types string, number, boolean or enum("a", "b").',
    ]);
    expect(result.errors[0]?.location).toMatchObject({ line: 1 });
  });

  it('reports a quoted parameter name', () => {
    const result = parse('@meta { id: "t" params: { "x y": string } }');

    expect(result.errors.map((error) => error.message)).toEqual([
      'Parameter name "x y" must be an identifier. Remove the quotes and special characters.',
    ]);
  });

  it.each(['"x"', '["x"]', 'null'])('keeps %s as an ordinary meta field', (value) => {
    expect(parse(`@meta { id: "t" params: ${value} }`).errors).toEqual([]);
  });

  it('accepts an empty parameter list', () => {
    expect(parse('@meta { id: "t" params: {} }').errors).toEqual([]);
  });
});
