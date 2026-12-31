import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const app = dirname(fileURLToPath(import.meta.url));
const root = resolve(app, '../..');
const argument = process.argv.find((value) => value.startsWith('--outdir='));
const outdir = argument ? resolve(argument.slice('--outdir='.length)) : join(app, 'dist');

rmSync(outdir, { recursive: true, force: true });
const { metafile } = await build({
  absWorkingDir: root,
  entryPoints: {
    extension: 'apps/vscode/src/extension.ts',
    server: 'packages/language-server/src/main.ts',
    web: 'apps/vscode/src/web.ts',
  },
  outdir,
  bundle: true,
  minify: true,
  platform: 'node',
  format: 'cjs',
  // The Node.js of VS Code 1.82
  target: 'node18',
  inject: ['apps/vscode/node18.mjs'],
  // The UMD builds of the LSP libraries require files which a bundle does not have
  mainFields: ['module', 'main'],
  external: ['vscode'],
  tsconfig: 'tsconfig.base.json',
  metafile: true,
});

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
    const files = existsSync(folder)
      ? readdirSync(folder).filter((file) => /^(?:licen[cs]e|notice)/i.test(file))
      : [];
    const body = files.map((file) => readFileSync(join(folder, file), 'utf-8').trim());
    texts.set(`${name}@${version}`, [`${name}@${version} (${license})`, ...body].join('\n\n'));
  }
  return [...texts.keys()].sort().map((key) => texts.get(key));
}

writeFileSync(
  join(outdir, 'THIRD-PARTY-NOTICES.txt'),
  `${notices(metafile.inputs).join('\n\n---\n\n')}\n`
);
