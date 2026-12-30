import { describe, expect, it } from 'vitest';
import type { TextContent } from '../types/index.js';
import { IMPORT_MERGE_POLICY, mergeBlockContent } from '../block-merge.js';

const text = (value: string): TextContent => ({
  type: 'TextContent',
  value,
  loc: { file: 'p.prs', line: 1, column: 1, offset: 0 },
});

describe('the first line of a merged text', () => {
  it.each([
    ['Shared.', '\n\n    ```sh\n    ls\n    ```\n', 'Shared.\n\n    ```sh\n    ls\n    ```'],
    ['\n    code\n\n', 'Own.', '    code\n\nOwn.'],
    ['ls', '\n\n    ls\n', '    ls'],
    ['    ls\nmore\n', 'more', '    ls\nmore'],
  ])('keeps its indentation when %j and %j join', (base, incoming, expected) => {
    const merged = mergeBlockContent(text(base), text(incoming), IMPORT_MERGE_POLICY);

    expect((merged as TextContent).value).toBe(expected);
  });
});
