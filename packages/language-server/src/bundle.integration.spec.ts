import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  createProtocolConnection,
  DefinitionRequest,
  DidOpenTextDocumentNotification,
  DocumentFormattingRequest,
  DocumentSymbolRequest,
  ExitNotification,
  InitializeRequest,
  PublishDiagnosticsNotification,
  ShutdownRequest,
  StreamMessageReader,
  StreamMessageWriter,
  WorkspaceFoldersRequest,
  type InitializeParams,
  type PublishDiagnosticsParams,
} from 'vscode-languageserver/node.js';
import { startProjectWorker } from './start-project-worker.js';
import { WorkerHost } from './worker-host.js';
import { projectPlaceOf } from './project-place.js';
import type { ProjectJob, ProjectResult } from './resolve-project.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../../..');
const URI = 'file:///work/project.prs';

describe('bundled language server over stdio', () => {
  let outdir: string;
  let server: ChildProcess;

  beforeAll(() => {
    outdir = mkdtempSync(join(tmpdir(), 'prs-bundle-'));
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

  it('resolves a project in the worker, without the environment', async () => {
    const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'prs-worker-')));
    process.env['PRS_SPEC_VALUE'] = 'secret';
    const host = new WorkerHost<ProjectJob, ProjectResult>(
      () => startProjectWorker(join(outdir, 'project-worker.js')),
      60_000
    );
    try {
      const file = join(root, 'main.prs');
      writeFileSync(join(root, 'promptscript.yaml'), 'input: { entry: main.prs }\n');
      writeFileSync(file, '');
      const place = projectPlaceOf(file, [root])!;
      const text = '@meta { id: "${PRS_SPEC_VALUE}" syntax: "1.6.0" }\n@use ./missing\n';

      const outcome = await host.run(root, { place, texts: new Map([[file, text]]) });

      expect(outcome).toMatchObject({
        kind: 'done',
        result: { sources: [file, join(root, 'missing.prs')], errors: [{ code: 'PS2001' }] },
      });
      expect(JSON.stringify(outcome)).not.toContain('secret');
    } finally {
      host.close();
      delete process.env['PRS_SPEC_VALUE'];
      rmSync(root, { recursive: true, force: true });
    }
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

      const stopped = await host.run(root, { place, texts: new Map([[file, large]]) });
      const next = await host.run(root, { place, texts: new Map() });

      expect(stopped).toEqual({ kind: 'stopped', reason: 'time' });
      expect(next).toMatchObject({ kind: 'done', result: { errors: [] } });
    } finally {
      host.close();
      rmSync(root, { recursive: true, force: true });
    }
  }, 60_000);

  it('starts the worker from the server, in a trusted workspace', async () => {
    const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'prs-worker-')));
    writeFileSync(join(root, 'promptscript.yaml'), 'input: { entry: main.prs }\n');
    writeFileSync(join(root, 'main.prs'), '');
    server = spawn(process.execPath, [join(outdir, 'server.js'), '--stdio']);
    const client = createProtocolConnection(
      new StreamMessageReader(server.stdout!),
      new StreamMessageWriter(server.stdin!)
    );
    try {
      const missing = new Promise<PublishDiagnosticsParams>((done) => {
        client.onNotification(PublishDiagnosticsNotification.type, (params) => {
          if (params.diagnostics.some(({ code }) => code === 'PS2001')) done(params);
        });
      });
      client.onRequest(WorkspaceFoldersRequest.type, () => [
        { uri: pathToFileURL(root).href, name: 'work' },
      ]);
      client.listen();
      await client.sendRequest(InitializeRequest.type, {
        capabilities: { workspace: { workspaceFolders: true } },
        processId: null,
        rootUri: null,
        initializationOptions: { trusted: true },
      } as InitializeParams);
      await client.sendNotification(DidOpenTextDocumentNotification.type, {
        textDocument: {
          uri: pathToFileURL(join(root, 'main.prs')).href,
          languageId: 'promptscript',
          version: 1,
          text: '@meta { id: "t" syntax: "1.6.0" }\n@use ./missing\n',
        },
      });

      expect((await missing).diagnostics).toHaveLength(1);
    } finally {
      client.dispose();
      server.kill();
      rmSync(root, { recursive: true, force: true });
    }
  }, 20_000);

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
