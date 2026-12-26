import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { mapModelToTarget } from '../packages/core/src/model-catalog.js';

const ROOT = join(__dirname, '..');

const TARGETS = {
  'Claude Code': 'claude',
  'GitHub Copilot': 'github',
  'Factory AI': 'factory',
  Cursor: 'cursor',
  Codex: 'codex',
} as const;

/** Rows of the hand-written tables that show what each target writes for `opus`. */
const EXPECTED = Object.entries(TARGETS).map(([label, target]) => [
  label,
  mapModelToTarget('opus', target).value ?? 'omitted',
]);

function written(cell: string): string {
  return cell.startsWith('omitted') ? 'omitted' : cell;
}

function homeRows(): string[][] {
  const html = readFileSync(join(ROOT, 'apps/docs/src/components/home.html'), 'utf-8');
  const table = html.split('<table class="home-models">')[1]?.split('</table>')[0] ?? '';
  return [...table.matchAll(/<td>([^<]+)<\/td>\s*<td><[^>]+>([^<]+)</g)].map((row) => [
    row[1] ?? '',
    written(row[2] ?? ''),
  ]);
}

function readmeRows(): string[][] {
  const readme = readFileSync(join(ROOT, 'README.md'), 'utf-8');
  const section = readme.split('## Name a Model Once')[1]?.split('\n## ')[0] ?? '';
  return section
    .split('\n')
    .filter((line) => line.startsWith('|'))
    .slice(2)
    .map((line) => {
      const [, target = '', value = ''] = line.split('|').map((cell) => cell.trim());
      return [target, written(value.replaceAll('`', ''))];
    });
}

describe('model name tables', () => {
  it('match the catalog on the home page', () => {
    expect(homeRows()).toEqual(EXPECTED);
  });

  it('match the catalog in the README', () => {
    expect(readmeRows()).toEqual(EXPECTED);
  });
});
