import { chmodSync, copyFileSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const app = dirname(fileURLToPath(import.meta.url));
const root = resolve(app, '../..');
const argument = process.argv.find((value) => value.startsWith('--outdir='));
const outdir = argument ? resolve(argument.slice('--outdir='.length)) : join(app, 'dist');

rmSync(outdir, { recursive: true, force: true });
const shared = {
  absWorkingDir: root,
  outdir,
  bundle: true,
  minify: true,
  platform: 'node',
  format: 'cjs',
  // The Node.js of VS Code 1.82
  target: 'node18',
  // The UMD builds of the LSP libraries require files which a bundle does not have
  mainFields: ['module', 'main'],
  external: ['vscode'],
  tsconfig: 'tsconfig.base.json',
  metafile: true,
};
/**
 * The server and its worker resolve without Git, but the same files import Git and child
 * processes. In the bundle these are functions which throw, so it can not start a program.
 */
const withoutPrograms = {
  name: 'without-programs',
  setup({ onResolve, onLoad }) {
    onResolve({ filter: /^(?:simple-git|(?:node:)?child_process)$/ }, ({ path, importer }) =>
      /[\\/]packages[\\/]resolver[\\/]/.test(importer)
        ? { path, namespace: 'no-program' }
        : undefined
    );
    onLoad({ filter: /.*/, namespace: 'no-program' }, () => ({
      // The build fails when the resolver imports one more function of these modules
      contents: `const refuse = () => { throw new Error('The language server starts no program'); };
        export { refuse as execFile, refuse as spawn, refuse as simpleGit };
        export class GitError extends Error {}`,
    }));
  },
};
const builds = await Promise.all([
  build({
    ...shared,
    entryPoints: {
      server: 'packages/language-server/src/main.ts',
      'project-worker': 'packages/language-server/src/project-worker.ts',
    },
    // Only here: the server has its own process, the extension host is shared
    inject: ['apps/vscode/node18.mjs'],
    plugins: [withoutPrograms],
  }),
  build({
    ...shared,
    entryPoints: { extension: 'apps/vscode/src/extension.ts', web: 'apps/vscode/src/web.ts' },
  }),
]);

// The language client looks for it next to its own code, to end a server which hangs
const terminate = join(outdir, 'terminateProcess.sh');
const client = createRequire(join(app, 'package.json')).resolve('vscode-languageclient/node');
copyFileSync(join(dirname(client), 'lib/node/terminateProcess.sh'), terminate);
chmodSync(terminate, 0o755);

/** The licence texts of the packages inside the bundles, which their licences ask for. */
function notices(inputs) {
  const folders = new Set();
  for (const input of Object.keys(inputs)) {
    const found = /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(input);
    if (found) folders.add(join(root, found[1]));
  }
  const texts = new Map();
  for (const folder of folders) {
    const { name, version, license } = JSON.parse(
      readFileSync(join(folder, 'package.json'), 'utf-8')
    );
    // Also names like thirdpartynotices.txt
    const files = readdirSync(folder).filter((file) =>
      /^[^.]*(?:licen[cs]e|notice|copying)[^.]*(?:\.(?:md|txt))?$/i.test(file)
    );
    if (files.length === 0) throw new Error(`${name}@${version} has no licence file`);
    const body = files.map((file) => readFileSync(join(folder, file), 'utf-8').trim());
    texts.set(`${name}@${version}`, [`${name}@${version} (${license})`, ...body].join('\n\n'));
  }
  return [...texts.keys()].sort((a, b) => a.localeCompare(b)).map((key) => texts.get(key));
}

writeFileSync(
  join(outdir, 'THIRD-PARTY-NOTICES.txt'),
  `${notices(Object.assign({}, ...builds.map(({ metafile }) => metafile.inputs))).join('\n\n---\n\n')}\n`
);
