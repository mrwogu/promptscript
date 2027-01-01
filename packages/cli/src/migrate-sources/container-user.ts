/** The start of a command which runs in a container, such as `docker compose run` */
const CONTAINER_COMMAND =
  /(?:^|[\s/])(?:docker|podman)(?:\.exe)?\s+(?:(?:container|compose)\s+)?(?:run|exec|create)\s/gi;
/** The option for the user, also after switches as in `-itu` */
const USER_OPTION = /^(?:-[diPqtT]*u|--user)/;

/** Options without a value, and options which have it in the same word */
const WHOLE_OPTION = /^(?:-[diPqtT]+|-[diPqtT]*[ehmpvw].+|--[a-z-]+=.*)$/;
const SWITCHES = new Set(
  ['rm', 'init', 'interactive', 'tty', 'detach', 'privileged', 'read-only', 'quiet'].map(
    (name) => `--${name}`
  )
);
/** Options with the value in the next word */
const SHORT_WITH_VALUE = /^-[diPqtT]*[ehmpvw]$/;
const WITH_VALUE = new Set(
  [
    'add-host',
    'attach',
    'cap-add',
    'cap-drop',
    'cidfile',
    'cpu-shares',
    'cpus',
    'cpuset-cpus',
    'detach-keys',
    'device',
    'dns',
    'dns-option',
    'dns-search',
    'entrypoint',
    'env',
    'env-file',
    'expose',
    'gpus',
    'group-add',
    'hostname',
    'ip',
    'ipc',
    'label',
    'label-file',
    'link',
    'log-driver',
    'log-opt',
    'mac-address',
    'memory',
    'memory-reservation',
    'memory-swap',
    'mount',
    'name',
    'net',
    'network',
    'network-alias',
    'pid',
    'pids-limit',
    'platform',
    'publish',
    'pull',
    'restart',
    'runtime',
    'security-opt',
    'shm-size',
    'stop-signal',
    'stop-timeout',
    'sysctl',
    'tmpfs',
    'ulimit',
    'userns',
    'uts',
    'volume',
    'volumes-from',
    'workdir',
  ].map((name) => `--${name}`)
);

/** Whether there are only options with their values. An unknown one can hide where they end. */
function areOnlyOptions(words: readonly string[]): boolean {
  let index = 0;
  while (index < words.length) {
    const word = words[index]!;
    if (WHOLE_OPTION.test(word) || SWITCHES.has(word)) index += 1;
    else if (SHORT_WITH_VALUE.test(word) || WITH_VALUE.has(word)) index += 2;
    else return false;
  }
  return index === words.length;
}

/**
 * Whether an option is the user of a container. `before` is the line up to the option, with one
 * character for each reference. After the name of the image the options are of another command.
 */
export function isContainerUser(option: string, before: string): boolean {
  if (!USER_OPTION.test(option)) return false;
  // A closed `$(pwd)` is a value, and an open one starts a command of its own
  const command = before
    .replaceAll(/\0 \( [^()`]*[)`]/g, '\0')
    .split(/[;&|()`]/)
    .at(-1)!;
  const start = [...command.matchAll(CONTAINER_COMMAND)].at(-1);
  if (!start) return false;
  const words = command.slice(start.index + start[0].length).split(/\s+/);
  return areOnlyOptions(words.filter((word) => word !== ''));
}
