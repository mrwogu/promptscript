import { commandName } from './short-password.js';

/** Programs in which `-p` is a password, apart from those which `canHaveSecret` knows */
const PROGRAMS = new Set([
  '7z',
  '7za',
  '7zz',
  'cbq',
  'couchbase-cli',
  'cqlsh',
  'cypher-shell',
  'rabbitmqadmin',
]);
/** Programs in which it is one after the word `login` */
const LOGIN_PROGRAMS = new Set([
  'az',
  'buildah',
  'crane',
  'docker',
  'helm',
  'nerdctl',
  'oc',
  'oras',
  'podman',
  'skopeo',
]);
/** Programs in which it is one only in the same word. Without a value they ask for it. */
const ATTACHED_PROGRAMS = new Set(['rar', 'unrar']);
/** Programs in which `-P` is a password */
const UPPER_PROGRAMS = new Set([
  'bcp',
  'mosquitto_pub',
  'mosquitto_rr',
  'mosquitto_sub',
  'osql',
  'sqlcmd',
  'unzip',
  'zip',
]);
/** Programs and words of a shell which can have another command among their words */
const LAUNCHERS = new Set(
  (
    'bash dash ksh sh zsh cmd powershell pwsh wsl winpty sudo doas env exec eval time timeout nohup ' +
    'nice command xargs find watch ssh docker docker-compose podman nerdctl kubectl oc npx pnpx bunx ' +
    'uvx uv pipx poetry pipenv echo printf if then else do while until ! {'
  ).split(' ')
);
/** Options whose value is a name, which can be the one of a program too */
const NAME_OPTION =
  /^--(?:context|hostname|label|name|namespace|network|network-alias|resource-group)$/;

const OPTION = /^-p=?(.*)$/;
const ATTACHED_OPTION = /^-(?:hp|p)(?!-$)(.+)$/;
const UPPER_OPTION = /^-P=?(.*)$/;
/**
 * The place of the first of the programs which a command runs, or -1. A file, a task or a container
 * can have the name of a program, so it counts only where a command can stand.
 */
export function programPlace(words: readonly string[], programs: ReadonlySet<string>): number {
  const first = words.findIndex((word) => word !== '' && !/^\w+=/.test(word));
  if (first < 0) return -1;
  const canLaunch = words[first]!.includes('\0') || LAUNCHERS.has(commandName(words[first]!));
  return words.findIndex((word, index) => {
    if (!programs.has(commandName(word))) return false;
    const before = words[index - 1] ?? '';
    return index === first || before === '--' || (canLaunch && !NAME_OPTION.test(before));
  });
}

/** The place of `login` as a command of the program, or -1. */
function loginPlace(words: readonly string[]): number {
  const program = programPlace(words, LOGIN_PROGRAMS);
  if (program < 0) return -1;
  const option = words.findIndex((word, index) => index > program && OPTION.test(word));
  return words.findIndex(
    (word, index) =>
      word === 'login' && index > program && index < option && !NAME_OPTION.test(words[index - 1]!)
  );
}

/** Whether a word after a place has a literal value of the option, in it or in the next word. */
function hasValue(words: readonly string[], place: number, option: RegExp): boolean {
  if (place < 0) return false;
  return words.some((word, index) => {
    const own = index > place ? option.exec(word)?.[1] : undefined;
    if (own === undefined) return false;
    return own === '' ? !/^(?:\0*$|-)/.test(words[index + 1] ?? '') : !/^\0*$/.test(own);
  });
}

/**
 * Whether a line of a shell gives a literal password to a program which takes it in `-p` or `-P`. In
 * most programs these are something else, such as a package, so an unknown one does not count.
 * References are one character.
 */
export function hasKnownPassword(line: string): boolean {
  // Without its quotes the command of `bash -c "..."` is like any other
  return line.split(/[;&|()`\n]/).some((command) => {
    const words = command.split(/\s+/);
    const program = programPlace(words, PROGRAMS);
    return (
      hasValue(words, program < 0 ? loginPlace(words) : program, OPTION) ||
      hasValue(words, programPlace(words, ATTACHED_PROGRAMS), ATTACHED_OPTION) ||
      hasValue(words, programPlace(words, UPPER_PROGRAMS), UPPER_OPTION)
    );
  });
}
