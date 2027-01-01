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
const OPTION = /^-p=?(.*)$/;

/** The place of the word after which `-p` is a password, or -1. */
function passwordPlace(words: readonly string[]): number {
  const names = words.map((word) => word.replace(/^.*\//, '').replace(/\.exe$/i, ''));
  const program = names.findIndex((name) => PROGRAMS.has(name));
  if (program >= 0) return program;
  const loginProgram = names.findIndex((name) => LOGIN_PROGRAMS.has(name));
  return loginProgram < 0 ? -1 : names.indexOf('login', loginProgram + 1);
}

/**
 * Whether a line of a shell gives a literal password to a program which takes it in `-p`. In most
 * programs `-p` is something else, such as a package, so an unknown one does not count. References
 * are one character.
 */
export function hasKnownPassword(line: string): boolean {
  // Without its quotes the command of `bash -c "..."` is like any other
  return line.split(/[;&|()`\n]/).some((command) => {
    const words = command.split(/\s+/);
    const place = passwordPlace(words);
    if (place < 0) return false;
    return words.some((word, index) => {
      const own = index > place ? OPTION.exec(word)?.[1] : undefined;
      const value = own === '' ? (words[index + 1] ?? '') : (own ?? '');
      return !/^(?:\0*$|-)/.test(value);
    });
  });
}
