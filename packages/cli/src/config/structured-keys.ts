type Shape = 'list' | 'map';

const TARGET_LISTS = [
  'excludeAgents',
  ...['allow', 'ask', 'deny'].map((key) => `settings.permissions.${key}`),
];
const TARGET_MAPS = ['settings', 'settings.enabledPlugins', 'settings.env', 'settings.permissions'];

/** The keys of one target, in the list of the config and in the one of a build profile. */
function keysOfTargets(keys: readonly string[]): string[] {
  return ['targets.*.*', 'builds.*.targets.*.*'].flatMap((target) =>
    keys.map((key) => `${target}.${key}`)
  );
}

/**
 * Config keys which hold only a list or only a map. A `*` stands for any name or list item.
 * A spec compares them with `schema/config.json`.
 */
export const LIST_KEYS: readonly string[] = [
  'builds.*.targets',
  'governance.admins',
  'governance.codeowners.protect',
  'governance.dataClasses',
  'governance.roles.*',
  'input.exclude',
  'input.include',
  'models.profiles.*.aliases',
  'models.supported',
  'output.resources',
  'policies',
  'policies.*.allow',
  'policies.*.allowed',
  'policies.*.approvals',
  'policies.*.checks',
  'policies.*.deny',
  'policies.*.environments',
  'policies.*.fields',
  'policies.*.floors',
  'policies.*.floors.*.dataClasses',
  'policies.*.floors.*.domains',
  'policies.*.floors.*.inputTypes',
  'policies.*.layers',
  'policies.*.match.dataClasses',
  'policies.*.match.domains',
  'policies.*.models',
  'policies.*.properties',
  'releases.environments',
  'targets',
  'validation.allowedPatterns',
  'validation.excludes',
  'validation.excludes.*.rules',
  'validation.requiredGuards',
  'watch.exclude',
  'watch.include',
  ...keysOfTargets(TARGET_LISTS),
];
export const MAP_KEYS: readonly string[] = [
  'builds',
  'builds.*',
  'builds.*.targets.*.*',
  'customConventions',
  'customConventions.*',
  'customConventions.*.rootWrapper',
  'customConventions.*.section',
  'customConventions.*.subsection',
  'eval',
  'eval.providers',
  'eval.providers.*',
  'formatting',
  'governance',
  'governance.codeowners',
  'governance.roles',
  'input',
  'models',
  'models.profiles',
  'models.profiles.*',
  'models.profiles.*.pricing',
  'models.profiles.*.targets',
  'output',
  'policies.*',
  'policies.*.approvals.*',
  'policies.*.floors.*',
  'policies.*.match',
  'registries',
  'registry',
  'registry.auth',
  'registry.cache',
  'registry.git',
  'registry.git.auth',
  'releases',
  'skillTargets',
  'targets.*.*',
  'validation',
  'validation.excludes.*',
  'validation.rules',
  'watch',
  ...keysOfTargets(TARGET_MAPS),
];

function matches(key: string, path: readonly string[]): boolean {
  const names = key.split('.');
  return (
    names.length === path.length &&
    names.every((name, index) => name === '*' || name === path[index])
  );
}

/** What the config needs at this place, undefined for a place which can hold a single value. */
export function structuredShape(path: readonly string[]): Shape | undefined {
  if (LIST_KEYS.some((key) => matches(key, path))) return 'list';
  return MAP_KEYS.some((key) => matches(key, path)) ? 'map' : undefined;
}

/** Whether the place is one entry of a `targets` list. */
export function isTargetEntry(path: readonly string[]): boolean {
  return (
    (path.length === 2 && path[0] === 'targets') ||
    (path.length === 4 && path[0] === 'builds' && path[2] === 'targets')
  );
}
