import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  createProtocolConnection,
  DefinitionRequest,
  DidOpenTextDocumentNotification,
  DocumentFormattingRequest,
  DocumentLinkRequest,
  DocumentSymbolRequest,
  ExitNotification,
  HoverRequest,
  InitializeRequest,
  PublishDiagnosticsNotification,
  ShutdownRequest,
  StreamMessageReader,
  StreamMessageWriter,
  WorkspaceFoldersRequest,
  type InitializeParams,
  type ProtocolConnection,
  type PublishDiagnosticsParams,
} from 'vscode-languageserver/node.js';
import { startProjectWorker } from './start-project-worker.js';
import { WorkerHost } from './worker-host.js';
import { projectPlaceOf } from './project-place.js';
import type { ProjectJob, ProjectResult } from './resolve-project.js';
import { RegistryCache } from '@promptscript/resolver';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const ROOT = resolve(__dirname, '../../..');
const URI = 'file:///work/project.prs';

describe('bundled language server over stdio', () => {
  const machine = { cacheDir: '', replacesConfig: false, addsRegistries: false };
  let outdir: string;
  let server: ChildProcess;

  beforeAll(() => {
    outdir = mkdtempSync(join(tmpdir(), 'prs-bundle-'));
    machine.cacheDir = join(outdir, 'cache');
    execFileSync(process.execPath, [join(ROOT, 'apps/vscode/esbuild.mjs'), `--outdir=${outdir}`], {
      cwd: ROOT,
    });
  });

  afterAll(() => {
    server?.kill();
    rmSync(outdir, { recursive: true, force: true });
  });

  const start = async () => {
    // VS Code 1.82 runs the server on Node.js 18, which does not have Object.groupBy
    const oldNode = join(outdir, 'old-node.cjs');
    writeFileSync(oldNode, 'delete Object.groupBy;');
    server = spawn(process.execPath, ['--require', oldNode, join(outdir, 'server.js'), '--stdio']);
    const client = createProtocolConnection(
      new StreamMessageReader(server.stdout!),
      new StreamMessageWriter(server.stdin!)
    );
    const published = new Promise<PublishDiagnosticsParams>((done) => {
      client.onNotification(PublishDiagnosticsNotification.type, done);
    });
    client.listen();
    await client.sendRequest(InitializeRequest.type, {
      capabilities: {},
      processId: null,
      rootUri: null,
    } as InitializeParams);
    await client.sendNotification(DidOpenTextDocumentNotification.type, {
      textDocument: {
        uri: URI,
        languageId: 'promptscript',
        version: 1,
        text: '@meta{id:"a" syntax:"1.4.0"}\n@identty { a: "b" }\n',
      },
    });
    return { client, published };
  };

  const read = (file: string): string => readFileSync(join(outdir, file), 'utf-8');

  it('adds the Object.groupBy shim to the server only', () => {
    // The extension host is shared with other extensions, and the web one is a browser
    expect(read('server.js')).toContain('Object.groupBy??=');
    expect(read('extension.js')).not.toContain('Object.groupBy??=');
    expect(read('web.js')).not.toContain('Object.groupBy??=');
  });

  it('has no Git and no child processes of the resolver', () => {
    const server = read('server.js');

    expect(server).toContain('The language server starts no program');
    expect(server).not.toContain('ls-remote');
    expect(read('THIRD-PARTY-NOTICES.txt')).not.toContain('simple-git@');
  });

  it('opens a local import', async () => {
    const { client } = await start();
    const uri = pathToFileURL(join(outdir, 'project.prs')).href;
    const target = join(outdir, 'base.prs');
    writeFileSync(target, '@identity {\n}\n');
    await client.sendNotification(DidOpenTextDocumentNotification.type, {
      textDocument: { uri, languageId: 'promptscript', version: 1, text: '@use ./base\n' },
    });

    const found = await client.sendRequest(DefinitionRequest.type, {
      textDocument: { uri },
      position: { line: 0, character: 7 },
    });

    expect(found).toMatchObject([{ uri: pathToFileURL(target).href }]);
    await client.sendRequest(ShutdownRequest.type);
    client.dispose();
    server.kill();
  });

  it('resolves a project in the worker', async () => {
    const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'prs-worker-')));
    const host = new WorkerHost<ProjectJob, ProjectResult>(
      () => startProjectWorker(join(outdir, 'project-worker.js')),
      60_000
    );
    try {
      const file = join(root, 'main.prs');
      writeFileSync(join(root, 'promptscript.yaml'), 'input: { entry: main.prs }\n');
      writeFileSync(file, '');
      const place = projectPlaceOf(file, [root])!;
      const text = '@meta { id: "t" syntax: "1.6.0" }\n@use ./missing\n';

      const outcome = await host.run(root, { place, machine, texts: new Map([[file, text]]) });

      expect(outcome).toMatchObject({
        kind: 'done',
        result: { sources: [file, join(root, 'missing.prs')], errors: [{ code: 'PS2001' }] },
      });
    } finally {
      host.close();
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('gives the worker no environment', async () => {
    const file = join(outdir, 'environment.cjs');
    writeFileSync(
      file,
      "const { parentPort } = require('node:worker_threads');\n" +
        'parentPort.postMessage(Object.keys(process.env));\n'
    );

    const names = await new Promise((done) => startProjectWorker(file).on('message', done));

    expect(names).toEqual([]);
  });

  it('stops a resolver which does not answer, and resolves the next project', async () => {
    const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'prs-worker-')));
    const host = new WorkerHost<ProjectJob, ProjectResult>(
      () => startProjectWorker(join(outdir, 'project-worker.js')),
      5_000
    );
    const meta = '@meta { id: "t" syntax: "1.6.0" }\n';
    const standards = (count: number): string =>
      `@standards {\n${Array.from({ length: count }, (_, i) => `k${i}: 1`).join('\n')}\n}\n`;
    try {
      const file = join(root, 'main.prs');
      writeFileSync(join(root, 'promptscript.yaml'), 'input: { entry: main.prs }\n');
      writeFileSync(file, meta);
      // One merge of the two takes about 20 s, and the resolver cannot stop in the middle of it
      writeFileSync(join(root, 'large.prs'), meta + standards(60_000));
      const place = projectPlaceOf(file, [root])!;
      const large = `${meta}@use ./large\n${standards(30_000)}`;

      const stopped = await host.run(root, { place, machine, texts: new Map([[file, large]]) });
      const next = await host.run(root, { place, machine, texts: new Map() });

      // A computer with other memory can end it in the other way
      expect(stopped).toMatchObject({
        kind: 'stopped',
        reason: expect.stringMatching(/^(?:time|memory)$/) as string,
      });
      expect(next).toMatchObject({ kind: 'done', result: { errors: [] } });
    } finally {
      host.close();
      rmSync(root, { recursive: true, force: true });
    }
  }, 60_000);

  describe('with a project', () => {
    const ACME = 'https://github.com/acme/standards';
    const META = '@meta { id: "t" syntax: "1.6.0" }\n';
    const SKILL = '---\nname: one\ndescription: d\n---\nText\n';
    let base: string;
    let root: string;
    let home: string;
    let client: ProtocolConnection;
    let found: PublishDiagnosticsParams['diagnostics'];

    beforeEach(() => {
      base = realpathSync.native(mkdtempSync(join(tmpdir(), 'prs-worker-')));
      [root, home] = [join(base, 'work'), join(base, 'home')];
      mkdirSync(home);
      write(root, { 'promptscript.yaml': 'input: { entry: main.prs }\n', 'main.prs': '' });
    });

    afterEach(() => {
      client.dispose();
      server.kill();
      rmSync(base, { recursive: true, force: true, maxRetries: 5 });
    });

    const uriOf = (...names: string[]): string => pathToFileURL(join(...names)).href;

    function write(folder: string, files: Record<string, string>): void {
      for (const [name, text] of Object.entries(files)) {
        mkdirSync(dirname(join(folder, name)), { recursive: true });
        writeFileSync(join(folder, name), text);
      }
    }

    /** A repository in the cache of `prs`, below the home folder of the spec. */
    async function cacheCopy(files: Record<string, string>): Promise<string> {
      const cache = new RegistryCache(join(home, '.promptscript/cache'));
      const copy = cache.getCachePath(ACME, 'v1.0.0');
      write(copy, files);
      const env = { ...process.env, HOME: home, GIT_CONFIG_NOSYSTEM: '1' };
      const git = (...args: string[]): string =>
        execFileSync('git', ['-C', copy, ...args], { env, encoding: 'utf-8' }).trim();
      git('init', '-q');
      git('add', '-A');
      git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', 't');
      const commit = git('rev-parse', 'HEAD');
      await cache.set(ACME, 'v1.0.0', commit);
      lock(commit);
      return copy;
    }

    function lock(commit: string): void {
      const entry = `{ version: v1.0.0, commit: ${commit}, integrity: sha256-x }`;
      write(root, {
        'promptscript.yaml': `input: { entry: main.prs }\nregistries: { '@acme': '${ACME}' }\n`,
        'promptscript.lock': `version: 1\ndependencies: { '${ACME}': ${entry} }\n`,
      });
    }

    async function open(text: string): Promise<void> {
      found = [];
      const env = { ...process.env, HOME: home, USERPROFILE: home };
      server = spawn(process.execPath, [join(outdir, 'server.js'), '--stdio'], { env });
      client = createProtocolConnection(
        new StreamMessageReader(server.stdout!),
        new StreamMessageWriter(server.stdin!)
      );
      client.onNotification(PublishDiagnosticsNotification.type, ({ diagnostics }) => {
        found = diagnostics;
      });
      client.onRequest(WorkspaceFoldersRequest.type, () => [{ uri: uriOf(root), name: 'work' }]);
      client.listen();
      await client.sendRequest(InitializeRequest.type, {
        capabilities: { workspace: { workspaceFolders: true } },
        processId: null,
        rootUri: null,
        initializationOptions: { trusted: true },
      } as InitializeParams);
      await client.sendNotification(DidOpenTextDocumentNotification.type, {
        textDocument: {
          uri: uriOf(root, 'main.prs'),
          languageId: 'promptscript',
          version: 1,
          text: META + text,
        },
      });
    }

    const until = (check: () => void | Promise<void>): Promise<void> => vi.waitFor(check, 20_000);
    const at = (line: number) => ({
      textDocument: { uri: uriOf(root, 'main.prs') },
      position: { line, character: 7 },
    });
    const opened = async (line: number): Promise<string[]> => {
      const targets = await client.sendRequest(DefinitionRequest.type, at(line));
      return ((targets ?? []) as { uri: string }[]).map(({ uri }) => uri);
    };

    it('starts the worker from the server, in a trusted workspace', async () => {
      await open('@use ./missing\n');

      await until(() => expect(found.map(({ code }) => code)).toEqual(['PS2001']));
    }, 30_000);

    it('opens a file and the skills of a cached repository, which are not verified', async () => {
      const copy = await cacheCopy({
        'a.prs': `${META}@use ./parts/b\n`,
        'parts/b.prs': `${META}@standards {\n  code: "a"\n}\n`,
        'skills/one/SKILL.md': SKILL,
        'skills/group/two/two.md': SKILL.replace('one', 'two'),
      });
      // The last statement has a target only when the import inside of the copy was read
      await open(
        '@use @acme/a@v1.0.0\n@use @acme/skills@v1.0.0\n@extend standards { code!: "b" }\n' +
          '@extend restrictions { a: 1 }\n'
      );

      await until(async () => expect(await opened(1)).toEqual([uriOf(copy, 'a.prs')]));
      expect(await opened(2)).toEqual([
        uriOf(copy, 'skills/one/SKILL.md'),
        uriOf(copy, 'skills/group/two/two.md'),
      ]);
      expect(await client.sendRequest(HoverRequest.type, at(1))).toMatchObject({
        contents: { value: expect.stringContaining('Not verified') as string },
      });
      expect(await client.sendRequest(DocumentLinkRequest.type, at(1))).toMatchObject([
        { tooltip: expect.stringContaining('Not verified') as string },
      ]);
      await until(() => expect(found.map(({ range }) => range.start.line)).toEqual([4]));
    }, 30_000);

    it.each<[string, () => Promise<unknown>]>([
      ['is not complete', () => cacheCopy({ 'other.prs': META })],
      ['is not there', () => Promise.resolve(lock('a'.repeat(40)))],
      [
        'has another commit than the lockfile',
        async () => {
          await cacheCopy({ 'a.prs': META });
          lock('b'.repeat(40));
        },
      ],
    ])(
      'says nothing about an import when the copy %s',
      async (_, prepare) => {
        await prepare();

        await open('@use @acme/a@v1.0.0\n@use ./missing\n');

        // The finding shows that the project was resolved
        await until(() => expect(found.map(({ range }) => range.start.line)).toEqual([2]));
        expect(await opened(1)).toEqual([]);
      },
      30_000
    );
  });

  it('ships the licence and the third party notices of the bundled packages', () => {
    const notices = read('THIRD-PARTY-NOTICES.txt');

    expect(notices).toContain('vscode-jsonrpc@');
    expect(notices).toContain('NOTICES AND INFORMATION');
    expect(notices).toContain('chevrotain@');
  });

  it.skipIf(process.platform === 'win32')('ships the script which ends a hung server', () => {
    expect(statSync(join(outdir, 'terminateProcess.sh')).mode & 0o111).not.toBe(0);
  });

  it('answers real requests, also without Object.groupBy', async () => {
    const { client, published } = await start();

    expect((await published).diagnostics.map((found) => found.code)).toEqual(['PS019']);
    const textDocument = { uri: URI };
    const symbols = await client.sendRequest(DocumentSymbolRequest.type, { textDocument });
    expect(symbols?.map((symbol) => symbol.name)).toEqual(['@meta', '@identty']);
    const edits = await client.sendRequest(DocumentFormattingRequest.type, {
      textDocument,
      options: { tabSize: 2, insertSpaces: true },
    });
    expect(edits?.[0]?.newText).toContain('@meta {\n  id: "a"');

    await client.sendRequest(ShutdownRequest.type);
    const exited = new Promise((done) => server.once('exit', done));
    await client.sendNotification(ExitNotification.type);
    expect(await exited).toBe(0);
    client.dispose();
  });

  it('checks again in a new process after the old one was killed', async () => {
    const first = await start();
    await first.published;
    const died = new Promise((done) => server.once('exit', done));
    server.kill('SIGKILL');
    await died;
    first.client.dispose();

    const second = await start();

    expect((await second.published).diagnostics.map((found) => found.code)).toEqual(['PS019']);
    await second.client.sendRequest(ShutdownRequest.type);
    second.client.dispose();
  });
});
