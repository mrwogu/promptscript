import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, win32 } from 'node:path';

/**
 * What a project needs from the computer. The server reads it and gives it to the worker, which
 * has no environment. The other configs are not read, it is enough that they can be there.
 */
export interface MachineConfig {
  /** The cache folder of `prs` */
  readonly cacheDir: string;
  /** A variable names another config than the one of the project */
  readonly replacesConfig: boolean;
  /** A config of the user or the system, or a variable, can add a registry */
  readonly addsRegistries: boolean;
}

/** The cache folder of `prs`. It looks at no file. */
export function cacheFolder(home = homedir()): string {
  return join(home, '.promptscript', 'cache');
}

/** The config of the whole computer. */
export function systemConfigPath(
  platform: NodeJS.Platform,
  programData = String.raw`C:\ProgramData`
): string {
  return platform === 'win32'
    ? win32.join(programData, 'promptscript', 'config.yaml')
    : '/etc/promptscript/config.yaml';
}

/** Looks at the same places as `prs`. */
export function readMachineConfig(
  environment: Readonly<NodeJS.ProcessEnv> = process.env,
  home = homedir(),
  systemConfig = systemConfigPath(process.platform, environment['ProgramData'])
): MachineConfig {
  const folder = join(home, '.promptscript');
  return {
    cacheDir: cacheFolder(home),
    replacesConfig: Boolean(environment['PROMPTSCRIPT_CONFIG']),
    addsRegistries:
      Boolean(environment['PROMPTSCRIPT_REGISTRY_GIT_URL']) ||
      Boolean(environment['PROMPTSCRIPT_REGISTRY_URL']) ||
      existsSync(join(folder, 'config.yaml')) ||
      existsSync(systemConfig),
  };
}
