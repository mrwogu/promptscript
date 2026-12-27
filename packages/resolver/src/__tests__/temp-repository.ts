import { existsSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

/** The links of a registry folder may reach the whole repository which holds it. */
export function isTempInRepository(): boolean {
  let folder = realpathSync(tmpdir());
  while (folder !== dirname(folder) && !existsSync(join(folder, '.git'))) folder = dirname(folder);
  return existsSync(join(folder, '.git'));
}
