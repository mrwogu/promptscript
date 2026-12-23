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
      'Parameter name "x y" is not an identifier.',
    ]);
  });

  it.each(['"x"', '["x"]', 'null'])('keeps %s as an ordinary meta field', (value) => {
    expect(parse(`@meta { id: "t" params: ${value} }`).errors).toEqual([]);
  });

  it('accepts an empty parameter list', () => {
    expect(parse('@meta { id: "t" params: {} }').errors).toEqual([]);
  });
});

describe('meta params which are not a parameter list', () => {
  it.each(['{ string: string }', '{ x: 1, x: string }', '{ "x": string }'])(
    'explains how a parameter is written: %s',
    (params) => {
      const result = parse(`@meta { id: "t" params: ${params} }`);

      expect(result.errors.map((error) => error.message)).toEqual([
        'Parameters could not be read. Write each one once, as a name without quotes which is not a reserved word, followed by its type.',
      ]);
    }
  );

  it('reports only the ! modifier for a parameter which has it', () => {
    const result = parse('@meta { id: "t" params: { x!: string } }');

    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]?.message).toContain("'!' replace modifier");
  });
});

describe('meta params field with a mark or a default', () => {
  const MESSAGE =
    'The "params" field of @meta takes no "?", no "!" and no default. ' +
    'Write them on a parameter, such as { name?: string } or { name: string = "x" }.';

  it.each([
    ['?', 'params?: { x: string }'],
    ['a default', 'params: { x: string } = { x: "a" }'],
    ['both', '"params"?: { x: string } = {}'],
    ['?', 'params?: {}'],
    ['a default', 'params: {} = { x: "a" }'],
  ])('reports %s: %s', (_name, field) => {
    const result = parse(`@meta { id: "t" ${field} }`);

    expect(result.errors.map((error) => error.message)).toEqual([MESSAGE]);
    expect(result.errors[0]?.location).toMatchObject({ line: 1, column: 17 });
  });

  it('reports the ! modifier', () => {
    const result = parse('@meta { id: "t" params!: { x: string } }');

    expect(result.errors.map((error) => error.message)).toEqual([MESSAGE]);
  });
});
