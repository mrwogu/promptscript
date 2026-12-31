import { noopLogger } from '@promptscript/core';
import { parseAgentMd, parseSkillMd } from '@promptscript/resolver';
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

/** Why a file is left out when a compile could not read it. Its error can quote the source. */
export const UNREADABLE =
  'PromptScript cannot read its header, for example because it has too many entries';

function isRead(read: () => unknown): boolean {
  try {
    return read() !== undefined;
  } catch {
    return false;
  }
}

/** A header which is no valid YAML is read line by line, and a limit could be lost there. */
const STRICT_LOGGER = {
  ...noopLogger,
  warn: (message: string): never => {
    throw new Error(message);
  },
};

/** Whether a compile can read an agent file. */
export function canReadAgent(text: string): boolean {
  return isRead(() => parseAgentMd(text, '<agent>', STRICT_LOGGER));
}

/** Whether a compile can read a SKILL.md. */
export function canReadSkill(text: string): boolean {
  return isRead(() => parseSkillMd(text, '<skill>', () => undefined));
}
