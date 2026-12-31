import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  createProtocolConnection,
  DidOpenTextDocumentNotification,
  DocumentFormattingRequest,
  DocumentSymbolRequest,
  ExitNotification,
  InitializeRequest,
  PublishDiagnosticsNotification,
  ShutdownRequest,
  StreamMessageReader,
  StreamMessageWriter,
  type InitializeParams,
  type PublishDiagnosticsParams,
} from 'vscode-languageserver/node.js';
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

  it('answers real requests, also without Object.groupBy', async () => {
    // VS Code 1.82 runs the server on Node.js 18, which does not have it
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
});
