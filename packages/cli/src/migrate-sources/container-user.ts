/** The start of a command which runs in a container, such as `docker compose run` */
const CONTAINER_COMMAND =
  /(?:^|[\s/])(?:docker|podman)(?:\.exe)?\s+(?:(?:container|compose)\s+)?(?:run|exec|create)\s/gi;
/** The option for the user, also after switches as in `-itu` */
const USER_OPTION = /^(?:-[diPqtT]*u|--user)/;

/** Options without a value, and options which have it in the same word */
const WHOLE_OPTION = /^(?:-[diPqtT]+|-[diPqtT]*[acehlmpvw].+|--[a-z\d-]+=.*)$/;
/** An option with the value in the next word */
const SHORT_WITH_VALUE = /^-[diPqtT]*[acehlmpvw]$/;
/** `podman exec -l` has no value */
const LATEST = /^-[diPqtT]*l/;

function longOptions(names: string): ReadonlySet<string> {
  return new Set(
    names
      .trim()
      .split(/\s+/)
      .map((name) => `--${name}`)
  );
}

/** The switches of `run`, `create` and `exec` in Docker, its Compose and Podman */
const SWITCHES = longOptions(`
  build no-deps no-tty no-TTY quiet-build quiet-pull remove-orphans service-ports use-aliases detach disable-content-trust env-host http-proxy init interactive no-healthcheck no-hostname
  no-hosts oom-kill-disable passwd privileged publish-all quiet read-only read-only-tmpfs replace
  rm rmi rootfs sig-proxy tls-verify tty unsetenv-all use-api-socket
`);
/** Their options with the value in the next word */
const WITH_VALUE = longOptions(`
  add-host annotation arch attach authfile blkio-weight blkio-weight-device cap-add cap-drop
  cert-dir cgroup-conf cgroup-parent cgroupns cgroups chrootdirs cidfile conmon-pidfile cpu-count
  cpu-percent cpu-period cpu-quota cpu-rt-period cpu-rt-runtime cpu-shares cpus cpuset-cpus
  cpuset-mems creds decryption-key detach-keys device device-cgroup-rule device-read-bps
  device-read-iops device-write-bps device-write-iops dns dns-option dns-search domainname
  entrypoint env env-file env-from-file env-merge expose gidmap gpus group-add group-entry health-cmd
  health-interval health-log-destination health-max-log-count health-max-log-size
  health-on-failure health-retries health-start-interval health-start-period health-startup-cmd
  health-startup-interval health-startup-retries health-startup-success health-startup-timeout
  health-timeout hostname hosts-file hostuser image-volume index init-path io-maxbandwidth io-maxiops ip
  ip6 ipc isolation label label-file link link-local-ip log-driver log-opt mac-address memory
  memory-reservation memory-swap memory-swappiness mount name net network network-alias
  oom-score-adj os passwd-entry personality pid pidfile pids-limit platform pod pod-id-file
  preserve-fd preserve-fds publish pull rdt-class requires restart retry retry-delay runtime
  sched-policy sdnotify seccomp-policy secret security-opt shm-size shm-size-systemd stop-signal
  stop-timeout storage-opt subgidname subuidname sysctl systemd timeout tmpfs tz uidmap ulimit
  umask unsetenv userns uts variant volume volume-driver volumes-from workdir
`);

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
  const rest = command.slice(start.index + start[0].length).split(/\s+/);
  const words = rest.filter((word) => word !== '');
  if (/exec\s$/i.test(start[0]) && words.some((word) => LATEST.test(word))) return false;
  return areOnlyOptions(words);
}
