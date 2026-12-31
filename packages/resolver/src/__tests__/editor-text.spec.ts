import { describe, expect, it } from 'vitest';
import { editorWithEveryFile } from './editor-text.js';

describe('editorWithEveryFile', () => {
  const textOf = editorWithEveryFile('MARK');

  it('should give a missing file a text with the mark', () => {
    const text = textOf(`${__filename}.missing`);

    expect(text).toContain('leaked: "MARK"');
  });

  it('should give a file on the disk its own text', () => {
    const text = textOf(__filename);

    expect(text).toContain("describe('editorWithEveryFile'");
  });
});
