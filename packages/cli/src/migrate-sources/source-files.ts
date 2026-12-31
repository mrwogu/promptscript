import type { CliServices } from '../services.js';

/** More than a config or a rule needs. Reading a header or JSON of any size could take very long. */
const MAX_TEXT_BYTES = 1024 * 1024;

/** The text of a file of another tool. Stops with its name when it is no plain file or too large. */
export async function readSource(path: string, services: CliServices): Promise<string> {
  const stat = await services.fs.lstat?.(path);
  if (stat && !stat.isFile()) throw new Error(`${path} is no regular file`);
  if (stat && stat.size > MAX_TEXT_BYTES) throw new Error(`${path} is larger than 1 MB`);
  return services.fs.readFile(path, 'utf-8');
}
