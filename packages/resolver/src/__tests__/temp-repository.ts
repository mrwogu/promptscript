import { existsSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

/** The links of a registry folder may reach the whole repository which holds it. */
export function isTempInRepository(): boolean {
  let folder = realpathSync(tmpdir());
  while (!existsSync(join(folder, '.git'))) {
    if (folder === dirname(folder)) return false;
    folder = dirname(folder);
  }
  return true;
}
