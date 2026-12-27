/**
 * Runs the CLI from source as a user does: lock, compile, vendor and pull with a real Git
 * repository, a clone of a project with vendored files, file paths longer than 260 characters,
 * and compiles at the same time in one folder. CI runs it on Windows, where most specs with a
 * real repository are skipped.
 *
 * Usage: node scripts/cli-smoke.mjs
 *
 * It needs no network. The project folders are in `tmp/cli-smoke` and are removed at the end.
 */
import { execFileSync, spawn } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const register = import.meta.resolve('@swc-node/register/esm-register');
const cli = join(root, 'packages', 'cli', 'src', 'cli.ts');
const LOCKFILE = 'promptscript.lock';
const RACE_ROUNDS = 5;
let failures = 0;

// Inside the repository, because Node looks up the loader from the current folder
mkdirSync(join(root, 'tmp', 'cli-smoke'), { recursive: true });
const work = mkdtempSync(join(root, 'tmp', 'cli-smoke', 'run-'));
const home = join(work, 'home');
const served = join(work, 'served');
mkdirSync(home);
mkdirSync(served);
writeFileSync(
  join(home, '.gitconfig'),
  `[url "${pathToFileURL(served).href}/"]\n  insteadOf = https://git.test/\n` +
    '[user]\n  name = t\n  email = t@t.invalid\n[init]\n  defaultBranch = main\n'
);
const env = {
  ...process.env,
  HOME: home,
  USERPROFILE: home,
  GIT_CONFIG_GLOBAL: join(home, '.gitconfig'),
  NO_COLOR: '1',
  SWC_NODE_PROJECT: join(root, 'tsconfig.base.json'),
};

function check(name, isOk) {
  console.log(`${isOk ? 'ok  ' : 'FAIL'} ${name}`);
  if (!isOk) failures += 1;
}

function git(cwd, ...args) {
  return execFileSync(
    'git', // NOSONAR - test repositories only, PATH lookup is how git is found
    args,
    { cwd, env, encoding: 'utf-8', stdio: 'pipe' }
  ).trim();
}

function run(cwd, args) {
  return new Promise((done) => {
    const child = spawn(process.execPath, ['--import', register, cli, ...args], {
      cwd,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 120_000,
    });
    let output = '';
    child.stdout.on('data', (chunk) => (output += chunk));
    child.stderr.on('data', (chunk) => (output += chunk));
    child.on('close', (code) => done({ code, output }));
  });
}

async function prs(cwd, args, expected = 0) {
  const { code, output } = await run(cwd, args);
  check(`prs ${args.join(' ')} exits with ${expected}`, code === expected);
  if (code !== expected) console.log(output);
}

function write(cwd, path, content) {
  mkdirSync(dirname(join(cwd, path)), { recursive: true });
  writeFileSync(join(cwd, path), content);
}

const text = (cwd, path) => readFileSync(join(cwd, path), 'utf-8');

/** Git makes read-only files, which Windows does not delete. */
function remove(path) {
  if (!existsSync(path)) return;
  for (const entry of readdirSync(path, { recursive: true, withFileTypes: true })) {
    if (entry.isFile()) chmodSync(join(entry.parentPath, entry.name), 0o666);
  }
  rmSync(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}

/** Commit the files to the repository `org/<name>` and return the commit. */
function publish(name, tag, files) {
  const source = join(served, 'work', name);
  // With and without .git, as hosting services serve it
  const remotes = [join(served, 'org', name), join(served, 'org', `${name}.git`)];
  if (!existsSync(source)) {
    for (const folder of [source, ...remotes]) mkdirSync(folder, { recursive: true });
    git(source, 'init', '--quiet');
    git(source, 'config', 'core.autocrlf', 'false');
    // Not in the config of the home folder, where the CLI would get it too
    git(source, 'config', 'core.longpaths', 'true');
    for (const remote of remotes) git(remote, 'init', '--quiet', '--bare');
  }
  for (const [path, content] of Object.entries(files)) write(source, path, content);
  git(source, 'add', '.');
  git(source, '-c', 'commit.gpgSign=false', 'commit', '--quiet', '-m', tag);
  git(source, 'tag', tag);
  for (const remote of remotes) git(source, 'push', '--quiet', '--tags', remote, 'HEAD:main');
  return git(source, 'rev-parse', 'HEAD');
}

function createProject(name, repository, imports) {
  const cwd = join(work, name);
  write(
    cwd,
    'promptscript.yaml',
    "id: t\nsyntax: '1.0.0'\nincludePromptScriptSkill: false\n" +
      `registries:\n  '@r': https://git.test/org/${repository}\ntargets:\n  - claude\n`
  );
  write(cwd, '.promptscript/project.prs', `@meta { id: "p" syntax: "1.0.0" }\n${imports}\n`);
  return cwd;
}

/** Without the cache and the repository, so only the vendored files are left. */
async function offline(action) {
  remove(join(home, '.promptscript'));
  renameSync(join(served, 'org'), join(served, 'gone'));
  try {
    await action();
  } finally {
    renameSync(join(served, 'gone'), join(served, 'org'));
  }
}

const standards = (value) =>
  `@meta { id: "base" syntax: "1.0.0" }\n@standards { code: ["${value}"] }\n`;
const skill = (value) =>
  '---\nname: review\ndescription: Review\nreferences:\n  - references/rules.md\n---\n\n' +
  `${value}\n`;

/** Commit the project with its vendored files, as a team shares it, and use a clone of it. */
async function cloneProject(cwd) {
  git(cwd, 'init', '--quiet');
  git(cwd, 'add', '--all');
  git(cwd, 'add', '--force', '.promptscript/vendor');
  git(cwd, '-c', 'commit.gpgSign=false', 'commit', '--quiet', '-m', 'project');
  for (const autocrlf of ['true', 'false']) {
    const clone = join(work, `clone-${autocrlf}`);
    git(work, 'clone', '--quiet', '-c', `core.autocrlf=${autocrlf}`, cwd, clone);
    console.log(`clone with core.autocrlf=${autocrlf}`);
    await offline(async () => {
      await prs(clone, ['vendor', 'check']);
      await prs(clone, ['compile', '--dry-run']);
    });
  }
}

async function lockAndVendor() {
  const first = publish('repo', 'v1.0.0', {
    'base.prs': standards('ONE'),
    'skills/review/SKILL.md': skill('Text one.'),
    'skills/review/references/rules.md': '# Rules\n\nRule one.\n',
    'skills/review/references/crlf.md': 'Line one.\r\nLine two.\r\n',
  });
  const imports = '@inherit @r/base@^1.0.0\n@use git.test/org/repo/skills/review@^1.0.0';
  const cwd = createProject('project', 'repo', imports);

  await prs(cwd, ['lock']);
  const lockfile = text(cwd, LOCKFILE);
  check('the lockfile has the commit', lockfile.includes(first));
  // `\0` stands between the parts of a reference
  check('the lockfile has no backslash and no CR', !/\\(?!0)|\r/.test(lockfile));
  await prs(cwd, ['lock']);
  check('a second lock changes nothing', text(cwd, LOCKFILE) === lockfile);
  await prs(cwd, ['compile']);
  await prs(cwd, ['compile', '--check']);
  check('the output has the inherited text', text(cwd, 'CLAUDE.md').includes('ONE'));

  await prs(cwd, ['vendor', 'sync']);
  await prs(cwd, ['vendor', 'check']);
  await offline(() => prs(cwd, ['compile', '--check']));
  await cloneProject(cwd);
  const rules = '.promptscript/vendor/git.test/org/repo/skills/review/references/rules.md';
  const original = text(cwd, rules);
  write(cwd, rules, `${original}Changed.\n`);
  await prs(cwd, ['vendor', 'check'], 1);
  await prs(cwd, ['compile'], 1);
  write(cwd, rules, original);

  const second = publish('repo', 'v1.1.0', {
    'base.prs': standards('TWO'),
    'skills/review/SKILL.md': skill('Text two.'),
  });
  await prs(cwd, ['lock']);
  check('lock keeps the commit', text(cwd, LOCKFILE) === lockfile);
  await prs(cwd, ['lock', '--update']);
  check('lock --update takes the new commit', text(cwd, LOCKFILE).includes(second));
  await prs(cwd, ['vendor', 'check'], 1);
  await prs(cwd, ['vendor', 'sync']);
  await prs(cwd, ['compile']);
  check('the output has the new text', text(cwd, 'CLAUDE.md').includes('TWO'));
  const output = text(cwd, '.claude/skills/review/SKILL.md');
  check('the skill has the new text', output.includes('Text two.'));

  const pulled = join(work, 'pull');
  write(
    pulled,
    'promptscript.yaml',
    "id: t\nsyntax: '1.0.0'\ninherit: '@team/base'\nregistry:\n  git:\n" +
      '    url: https://git.test/org/team\n    ref: v1.0.0\ntargets:\n  - claude\n'
  );
  publish('team', 'v1.0.0', { 'team/base.prs': standards('PULLED') });
  await prs(pulled, ['pull']);
  const inherited = join(pulled, '.promptscript', '.inherited', 'team', 'base.prs');
  const isPulled =
    existsSync(inherited) && readFileSync(inherited, 'utf-8') === standards('PULLED');
  check('pull writes the file as it is', isPulled);
}

/** A path of `length` characters, so the cache on Windows gets more than 260. */
function longPath(length) {
  const folders = `${'a'.repeat(40)}/`.repeat(6);
  return `${folders.slice(0, length - 10)}b/base.prs`;
}

async function longPaths() {
  const [first, second] = [longPath(200), longPath(230)];
  check('the paths are long', first.length === 200 && second.length === 230);
  publish('long', 'v1.0.0', {
    [first]: standards('LONG-200'),
    [second]: '@meta { id: "b" syntax: "1.0.0" }\n@restrictions { - "LONG-230" }\n',
  });
  const [parent, used] = [first, second].map((path) => path.slice(0, -'.prs'.length));
  const imports = `@inherit @r/${parent}@v1.0.0\n@use @r/${used}@v1.0.0`;
  const cwd = createProject('long-paths', 'long', imports);
  await prs(cwd, ['lock']);
  remove(join(home, '.promptscript'));
  await prs(cwd, ['compile']);
  const output = existsSync(join(cwd, 'CLAUDE.md')) ? text(cwd, 'CLAUDE.md') : '';
  check('the output has both files', output.includes('LONG-200') && output.includes('LONG-230'));
  await prs(cwd, ['vendor', 'sync']);
  await prs(cwd, ['vendor', 'check']);
  await offline(() => prs(cwd, ['compile', '--check']));
}

/** Three configs write into one folder at the same time, and share the list of its files. */
async function race() {
  const targets = ['claude', 'github', 'cursor'];
  for (let round = 1; round <= RACE_ROUNDS; round += 1) {
    const cwd = join(work, `race-${round}`);
    write(
      cwd,
      '.promptscript/project.prs',
      '@meta { id: "t" syntax: "1.0.0" }\n@identity { """Tester.""" }\n' +
        '@skills { a: { description: "A" content: "a" } }\n'
    );
    for (const target of targets) {
      const settings = `id: t\nsyntax: '1.0.0'\nincludePromptScriptSkill: false\n`;
      write(cwd, `${target}.yaml`, `${settings}targets:\n  - ${target}\n`);
    }
    const results = await Promise.all(
      targets.map((target) => run(cwd, ['compile', '-c', `${target}.yaml`]))
    );
    for (const { code, output } of results) if (code !== 0) console.log(output);
    check(
      `round ${round}: each compile ends well`,
      results.every(({ code }) => code === 0)
    );
    const manifest = '.promptscript-generated.json';
    const listed = existsSync(join(cwd, manifest))
      ? Object.keys(JSON.parse(text(cwd, manifest)).files)
      : [];
    const missing = readdirSync(cwd, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name).slice(cwd.length + 1))
      .map((path) => path.replaceAll('\\', '/'))
      .filter((path) => !path.startsWith('.promptscript') && !path.endsWith('.yaml'))
      .filter((path) => !listed.includes(path));
    if (missing.length > 0) console.log(`not in the manifest: ${missing.join(', ')}`);
    check(`round ${round}: the manifest has every file`, listed.length > 0 && missing.length === 0);
  }
}

try {
  await lockAndVendor();
  await longPaths();
  await race();
} finally {
  remove(work);
}
console.log(failures === 0 ? 'All checks passed' : `${failures} checks failed`);
process.exitCode = failures === 0 ? 0 : 1;
