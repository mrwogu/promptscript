import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BrowserResolver } from '../resolver.js';
import { VirtualFileSystem } from '../virtual-fs.js';

/** Projects with two skills of one name, shared with the Node resolver spec. */
interface Row {
  name: string;
  duplicate: boolean;
  files: Record<string, string>;
}

const PATH = '../../../resolver/src/__tests__/fixtures/skill-definitions.json';
const TABLE = JSON.parse(readFileSync(new URL(PATH, import.meta.url), 'utf8')) as Row[];

describe.each(['1.4.0', '1.7.0'])(
  'two definitions of a skill in the browser, syntax %s',
  (syntax) => {
    it.each(TABLE)('$name: duplicate $duplicate', async ({ files, duplicate }) => {
      const fs = new VirtualFileSystem();
      for (const [name, text] of Object.entries(files))
        fs.write(name, text.replace('SYNTAX', syntax));

      const { errors } = await new BrowserResolver({ fs }).resolve('project.prs');

      expect(errors.map(({ message }) => message)).toEqual(
        duplicate ? [expect.stringContaining('Duplicate skill name(s) detected')] : []
      );
    });
  }
);
