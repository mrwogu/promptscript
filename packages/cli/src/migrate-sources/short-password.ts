/** Commands in which `-p` is a folder, a file or a switch, wherever it stands */
const FILE_COMMANDS = new Set(['mkdir', 'cp', 'tsc']);
/** Commands in which `-p` is a package, as long as the name of the tool has not come */
const PACKAGE_RUNNERS = new Set(['npx', 'npm', 'pnpm', 'pnpx', 'yarn', 'bunx', 'bun', 'uvx']);
/** Commands in which the first `-p` after `run` is a package or a project */
const PROJECT_RUNNERS = new Set(['cargo', 'dotnet']);
const RUNNER_WORDS = new Set(['exec', 'dlx', 'x']);
/** Words which stand before the real command */
const WRAPPERS = new Set(['sudo', 'env', 'exec', 'time', 'nohup', 'command', 'cmd']);

const OPTION = /^-p(?:=|$)/;
/** Values which are no password */
const PLAIN_VALUES = [
  // A folder, a package with a scope or the next option
  /^(?:[@./~-]|\0+\/)/,
  // A version such as 3.12
  /^\d{1,2}(?:\.\d{1,2}){1,2}$/,
];
/** A part of `address:port:port`, where each can be a reference */
const PORT_PART = /^(?:\0*|\d*|\d{1,3}(?:\.\d{1,3}){3})$/;
/** The option of a shell, or of `cmd`, after which a whole line stands */
const LINE_OPTION = /^(?:-[a-z]*c|\/c)$/i;
/** A permission such as `Bash(mkdir -p x)` has a line too */
const PERMISSION = /^\w+\(/;
const SEPARATOR = /^(?:&&?|\|\|?|;|[({!]|then|do|else)$/;

/** The name of a command without its folder and the ending which it has on Windows. */
export function commandName(word: string): string {
  return word
    .replace(/^.*[/\\]/, '')
    .replace(/\.(?:bat|cmd|exe)$/i, '')
    .toLowerCase();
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
function toolOf(runner: string, words: readonly string[]): string | undefined {
  // For `uvx` the same words are names of tools
  const skipped = runner === 'uvx' ? new Set<string>() : RUNNER_WORDS;
  return words.find(
    (word, index) =>
      !skipped.has(word) &&
      !/^(?:-p|--package|--python|--from|--with)$/.test(words[index - 1] ?? '') &&
      (!word.startsWith('-') || word === '--')
  );
}

/** Whether it is sure that the `-p` at a place of a command is no password. */
function isOtherOption(words: readonly string[], place: number): boolean {
  const start = commandIndex(words);
  if (start < 0 || start >= place) return false;
  const name = commandName(words[start]!);
  if (FILE_COMMANDS.has(name)) return true;
  const before = words.slice(start + 1, place);
  if (PROJECT_RUNNERS.has(name)) {
    return before[0] === 'run' && !before.some((word) => word === '--' || OPTION.test(word));
  }
  if (!PACKAGE_RUNNERS.has(name)) return false;
  const tool = toolOf(name, before);
  return tool === undefined || FILE_COMMANDS.has(tool);
}

function isPlain(value: string): boolean {
  return (
    PLAIN_VALUES.some((pattern) => pattern.test(value)) ||
    value.split(':').every((part) => PORT_PART.test(part))
  );
}

/** Whether one command has a `-p` which is or can be a password. */
function hasPassword(words: readonly string[]): boolean {
  return words.some((word, index) => {
    if (!OPTION.test(word)) return false;
    const value = word === '-p' ? (words[index + 1] ?? '') : word.slice('-p='.length);
    // In the same word it is a value also with a hyphen at its start
    const isOwnValue = word !== '-p' && value.startsWith('-');
    return (isOwnValue || !isPlain(value.trim())) && !isOtherOption(words, index);
  });
}

/** The commands between the separators, each with its words. */
function commandsOf(words: readonly string[]): string[][] {
  const commands: string[][] = [[]];
  for (const word of words) {
    if (SEPARATOR.test(word)) commands.push([]);
    else if (word.endsWith(';')) {
      commands.at(-1)!.push(word.slice(0, -1));
      commands.push([]);
    } else if (word !== '') commands.at(-1)!.push(word);
  }
  return commands;
}

/**
 * Whether a shell line has a command with a password. A separator can also stand in a text with
 * quotes, so one without spaces around it only adds commands to check.
 */
function hasPasswordInLine(line: string): boolean {
  const lines = [line.replaceAll('\n', ' ; '), line.replaceAll(/[;&|()`\n]/g, ' ; ')];
  return lines.some((text) => commandsOf(text.split(/\s+/)).some(hasPassword));
}

/** The same for the arguments of a command. `cmd /c` runs them as a line. */
function hasPasswordInArguments(parts: readonly string[]): boolean {
  if (commandName(parts[0] ?? '') === 'cmd') return hasPasswordInLine(parts.join(' '));
  return hasPassword(parts) || commandsOf(parts).some(hasPassword);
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
    hasPasswordInArguments(parts) ||
    parts.some((part, index) => {
      if (!/\s/.test(part)) return false;
      if (!isLine(part, index)) return hasPassword(['', ...part.split(/\s+/)]);
      return hasPasswordInLine(part.replace(PERMISSION, ''));
    })
  );
}
