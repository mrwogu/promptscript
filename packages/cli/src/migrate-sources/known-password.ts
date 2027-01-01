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
/** They can have a task with the name `zip`, and there `-P` is a property or a profile */
const BUILD_TOOLS = new Set(['gradle', 'gradlew', 'mvn', 'mvnw']);

const OPTION = /^-p=?(.*)$/;
const ATTACHED_OPTION = /^-(?:hp|p)(?!-$)(.+)$/;
const UPPER_OPTION = /^-P=?(.*)$/;
/** Words which can stand before `login`. After another option it is a value, such as a name. */
const SWITCH =
  /^(?:-[Dvr]|--(?:debug|insecure|only-show-errors|remote|tls|tlsverify|verbose)|--[\w-]+=.*|[^-].*)$/;

/** The place of `login` as a command of the program, or -1. */
function loginPlace(names: readonly string[], words: readonly string[]): number {
  const program = names.findIndex((name) => LOGIN_PROGRAMS.has(name));
  if (program < 0) return -1;
  const option = words.findIndex((word, index) => index > program && OPTION.test(word));
  return names.findIndex(
    (name, index) =>
      name === 'login' && index > program && index < option && SWITCH.test(words[index - 1]!)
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
    const names = words.map(commandName);
    const placeIn = (programs: ReadonlySet<string>): number =>
      names.findIndex((name) => programs.has(name));
    const program = placeIn(PROGRAMS);
    return (
      hasValue(words, program < 0 ? loginPlace(names, words) : program, OPTION) ||
      hasValue(words, placeIn(ATTACHED_PROGRAMS), ATTACHED_OPTION) ||
      (placeIn(BUILD_TOOLS) < 0 && hasValue(words, placeIn(UPPER_PROGRAMS), UPPER_OPTION))
    );
  });
}
