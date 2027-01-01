/** Commands in which `-p` is a folder, a file or a switch, wherever it stands */
const FILE_COMMANDS = new Set(['mkdir', 'cp', 'tsc']);
/** Commands in which `-p` is a package, as long as the name of the tool has not come */
const PACKAGE_RUNNERS = new Set(['npx', 'npm', 'pnpm', 'pnpx', 'yarn', 'bunx', 'bun']);
const RUNNER_WORDS = new Set(['exec', 'dlx', 'x']);
/** Words which stand before the real command */
const WRAPPERS = new Set(['sudo', 'env', 'exec', 'time', 'nohup', 'command', 'cmd']);

const OPTION = /^-p(?:=|$)/;
/** A number is a port, and a folder or a reference is no password */
const PLAIN_VALUE = /^(?:[\d:]+(?:\s|$)|[\0@./~-]|$)/;
/** The option of a shell, or of `cmd`, after which a whole line stands */
const LINE_OPTION = /^(?:-[a-z]*c|\/c)$/i;
/** A permission such as `Bash(mkdir -p x)` has a line too */
const PERMISSION = /^\w+\(/;
const SEPARATOR = /^(?:&&?|\|\|?|;|[({!]|then|do|else)$/;

/** The name of a command without its folder and the ending which it has on Windows. */
function commandName(word: string): string {
  return word.replace(/^.*[/\\]/, '').replace(/\.(?:cmd|exe)$/i, '');
}

/** The place of the command itself, after variables and words such as `sudo`. */
function commandIndex(words: readonly string[]): number {
  let isWrapped = false;
  return words.findIndex((word) => {
    if (WRAPPERS.has(commandName(word))) {
      isWrapped = true;
      return false;
    }
    return !/^\w+=/.test(word) && !(isWrapped && /^(?:-|\/c$)/i.test(word));
  });
}

/** The tool between a package runner and a `-p`, when it has come before it. */
function toolOf(words: readonly string[]): string | undefined {
  return words.find(
    (word, index) =>
      !RUNNER_WORDS.has(word) &&
      !/^(?:-p|--package)$/.test(words[index - 1] ?? '') &&
      (!word.startsWith('-') || word === '--')
  );
}

/** Whether it is sure that the `-p` at a place of a command is no password. */
function isOtherOption(words: readonly string[], place: number): boolean {
  const start = commandIndex(words);
  if (start < 0 || start >= place) return false;
  const name = commandName(words[start]!);
  if (FILE_COMMANDS.has(name)) return true;
  if (!PACKAGE_RUNNERS.has(name)) return false;
  const tool = toolOf(words.slice(start + 1, place));
  return tool === undefined || FILE_COMMANDS.has(tool);
}

/** Whether one command has a `-p` which is or can be a password. */
function hasPassword(words: readonly string[]): boolean {
  return words.some((word, index) => {
    if (!OPTION.test(word)) return false;
    const value = word === '-p' ? (words[index + 1] ?? '') : word.slice('-p='.length);
    return !PLAIN_VALUE.test(value) && !isOtherOption(words, index);
  });
}

/** The commands of a shell line, each with its words. */
function commandsOf(line: string): string[][] {
  const commands: string[][] = [[]];
  for (const word of line.replaceAll('\n', ' ; ').split(/\s+/)) {
    if (SEPARATOR.test(word)) commands.push([]);
    else if (word.endsWith(';')) {
      commands.at(-1)!.push(word.slice(0, -1));
      commands.push([]);
    } else if (word !== '') commands.at(-1)!.push(word);
  }
  return commands;
}

/**
 * Whether a command has a literal password in `-p`. Each part is an argument, and references are
 * one character. It also says yes when it is not sure which command has the option.
 */
export function hasShortPassword(parts: readonly string[]): boolean {
  const isLine = (part: string, index: number): boolean =>
    index === 0 || LINE_OPTION.test(parts[index - 1]!) || PERMISSION.test(part);
  // A part with more than one word can have a command of its own
  return (
    hasPassword(parts) ||
    parts.some((part, index) => {
      if (!/\s/.test(part)) return false;
      if (!isLine(part, index)) return hasPassword(['', ...part.split(/\s+/)]);
      return commandsOf(part.replace(PERMISSION, '')).some(hasPassword);
    })
  );
}
