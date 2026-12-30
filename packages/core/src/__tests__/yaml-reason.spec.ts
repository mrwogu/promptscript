import { describe, expect, it } from 'vitest';
import { describeYamlError } from '../utils/index.js';

const at = [{ line: 2, col: 3 }];

describe('describeYamlError', () => {
  it.each([
    'Nested mappings are not allowed in compact mappings',
    'Map keys must be unique',
    'Tabs are not allowed as indentation',
    'Missing closing "quote',
    "Missing closing 'quote",
    'Missing , between flow sequence items',
  ])('keeps the reason "%s"', (known) => {
    expect(describeYamlError({ message: known, code: 'MISSING_CHAR', linePos: at })).toBe(
      `${known} at line 2, column 3`
    );
  });

  it.each(['reserved character @', 'reserved character `', 'directive indicator character %'])(
    'keeps the reason of a plain value which starts with a %s',
    (start) => {
      const message = `Plain value cannot start with ${start} at line 1, column 8:\n\ndummy-value`;

      expect(describeYamlError({ message, code: 'BAD_SCALAR_START', linePos: at })).toBe(
        `Plain value cannot start with ${start} at line 2, column 3`
      );
    }
  );

  it('drops what follows a known reason', () => {
    const error = { message: 'Unresolved tag: !dummy-value at line 1, column 1:\n\ndummy-value' };

    expect(describeYamlError(error)).toBe('Unresolved tag');
  });

  it('gives the reason of the code for a message which is not listed', () => {
    const error = {
      message: 'Plain value cannot start with dummy-value',
      code: 'BAD_SCALAR_START',
    };

    expect(describeYamlError(error, 'at line 4, column 1')).toBe(
      'A plain value cannot start with this character at line 4, column 1'
    );
  });

  it.each([{ code: 'NEW_CODE' }, {}])('gives a generic reason without a known code', (code) => {
    expect(describeYamlError({ message: 'New: dummy-value', ...code })).toBe(
      'the YAML syntax is not valid'
    );
  });

  it('keeps the name of a variable', () => {
    const message = 'Unresolved alias (the anchor must be set before the alias): ${VAR_1}';

    expect(describeYamlError({ message })).toBe(
      'Unresolved alias (the anchor must be set before the alias): ${VAR_1}'
    );
  });

  it.each(['dummy-value', '${VAR:-dummy-value}', '${VAR} dummy-value'])(
    'drops a suffix which is not only the name of a variable: %s',
    (suffix) => {
      expect(describeYamlError({ message: `Unresolved alias (x): ${suffix}` })).toBe(
        'Unresolved alias'
      );
    }
  );
});
