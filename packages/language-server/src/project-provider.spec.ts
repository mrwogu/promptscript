import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { PassThrough } from 'node:stream';
import { pathToFileURL } from 'node:url';
import {
  createConnection,
  createProtocolConnection,
  DefinitionRequest,
  DidChangeTextDocumentNotification,
  DidChangeWatchedFilesNotification,
  DidCloseTextDocumentNotification,
  DidOpenTextDocumentNotification,
  DocumentLinkRequest,
  HoverRequest,
  InitializeRequest,
  LogMessageNotification,
  PublishDiagnosticsNotification,
  ShutdownRequest,
  StreamMessageReader,
  StreamMessageWriter,
  WorkspaceFoldersRequest,
  type Diagnostic,
  type InitializeParams,
  type ProtocolConnection,
} from 'vscode-languageserver/node.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TRUSTED_NOTIFICATION } from './project-provider.js';
import { readProjectSettings } from './project-settings.js';
import { resolveProject, type ProjectJob, type ProjectResult } from './resolve-project.js';
import { startServer } from './server.js';
import type { JobMessage, WorkerLike } from './worker-host.js';

const META = '@meta { id: "t" syntax: "1.6.0" }\n';

type Answer = (job: ProjectJob) => Promise<ProjectResult>;

/** A worker without a thread. A job which rejects ends it. */
class FakeWorker extends EventEmitter implements WorkerLike {
  constructor(private readonly answer: Answer) {
    super();
  }
  postMessage(message: unknown): void {
    const { id, job } = message as JobMessage<ProjectJob>;
    this.answer(job).then(
      (result) => this.emit('message', { id, result }),
      () => this.emit('exit')
    );
  }
  terminate(): Promise<void> {
    return Promise.resolve();
  }
}

describe('the project of the open files', () => {
  let root: string;
  let uri: string;
  let client: ProtocolConnection;
  let found: Diagnostic[] | undefined;
  let logs: string[];
  let answer: Answer;
  let jobs: ProjectJob[];

  beforeEach(() => {
    root = realpathSync.native(mkdtempSync(join(tmpdir(), 'prs-provider-')));
    uri = pathToFileURL(join(root, 'main.prs')).href;
    write({ 'promptscript.yaml': 'input: { entry: main.prs }', 'main.prs': META });
    [found, logs, jobs] = [undefined, [], []];
    answer = (job) => resolveProject(job, readProjectSettings);
  });

  afterEach(async () => {
    await client.sendRequest(ShutdownRequest.type);
    client.dispose();
    rmSync(root, { recursive: true, force: true });
  });

  function write(files: Record<string, string>): void {
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, name)), { recursive: true });
      writeFileSync(join(root, name), text);
    }
  }

  async function open(text: string, { trusted = true } = {}): Promise<void> {
    const [toServer, toClient] = [new PassThrough(), new PassThrough()];
    startServer(
      createConnection(new StreamMessageReader(toServer), new StreamMessageWriter(toClient)),
      () =>
        new FakeWorker((job) => {
          jobs.push(job);
          return answer(job);
        })
    );
    client = createProtocolConnection(
      new StreamMessageReader(toClient),
      new StreamMessageWriter(toServer)
    );
    client.onNotification(PublishDiagnosticsNotification.type, ({ diagnostics }) => {
      found = diagnostics;
    });
    client.onNotification(LogMessageNotification.type, ({ message }) => {
      logs.push(message);
    });
    client.onRequest(WorkspaceFoldersRequest.type, () => [
      { uri: pathToFileURL(root).href, name: 'work' },
    ]);
    client.listen();
    await client.sendRequest(InitializeRequest.type, {
      capabilities: { workspace: { workspaceFolders: true } },
      processId: null,
      rootUri: null,
      initializationOptions: { trusted },
    } as InitializeParams);
    await client.sendNotification(DidOpenTextDocumentNotification.type, {
      textDocument: { uri, languageId: 'promptscript', version: 1, text },
    });
  }

  const change = (version: number, text: string): Promise<void> =>
    client.sendNotification(DidChangeTextDocumentNotification.type, {
      textDocument: { uri, version },
      contentChanges: [{ text }],
    });
  const until = (check: () => void): Promise<void> => vi.waitFor(check, 5000);
  const codes = (): unknown[] | undefined => found?.map(({ code }) => code);

  it('adds a missing import to the findings, until it is corrected', async () => {
    write({ 'part.prs': META });
    await open(`${META}@use ./missing\n`);
    await until(() => expect(codes()).toEqual(['PS2001']));

    await change(2, `${META}@use ./part\n`);

    await until(() => expect(codes()).toEqual([]));
    expect(found).toEqual([]);
  });

  it('keeps a finding while its line is the same', async () => {
    await open(`${META}@use ./missing\n`);
    await until(() => expect(codes()).toEqual(['PS2001']));
    answer = () => new Promise(() => undefined);
    found = undefined;

    await change(2, `${META}@use ./missing\n# more\n`);

    await until(() => expect(codes()).toEqual(['PS2001']));
  });

  it('sees a file which was added', async () => {
    await open(`${META}@use ./later\n`);
    await until(() => expect(codes()).toEqual(['PS2001']));
    write({ 'later.prs': META });

    await client.sendNotification(DidChangeWatchedFilesNotification.type, { changes: [] });

    await until(() => expect(codes()).toEqual([]));
  });

  it('starts nothing before the user trusts the workspace', async () => {
    await open(`${META}@use ./missing\n`, { trusted: false });
    await until(() => expect(codes()).toEqual([]));
    await new Promise((done) => setTimeout(done, 600));
    const before = jobs.length;

    await client.sendNotification(TRUSTED_NOTIFICATION);

    await until(() => expect(codes()).toEqual(['PS2001']));
    expect(before).toBe(0);
  });

  it('opens the file of a registry, and the skills of a folder', async () => {
    const skill = (name: string): string => `---\nname: ${name}\ndescription: d\n---\nText\n`;
    write({
      'registry/@core/base.prs': META,
      'all/one/SKILL.md': skill('one'),
      'all/two/SKILL.md': skill('two'),
    });
    await open(`${META}@use @core/base\n@use ./all\n`);
    const definition = (line: number): Promise<unknown> =>
      client.sendRequest(DefinitionRequest.type, {
        textDocument: { uri },
        position: { line, character: 7 },
      });
    const at = (name: string): object => ({ uri: pathToFileURL(join(root, name)).href });

    await until(async () =>
      expect(await definition(1)).toMatchObject([at('registry/@core/base.prs')])
    );
    expect(await definition(2)).toMatchObject([at('all/one/SKILL.md'), at('all/two/SKILL.md')]);
    const links = await client.sendRequest(DocumentLinkRequest.type, { textDocument: { uri } });
    expect(links).toHaveLength(1);
    expect(links?.[0]).not.toHaveProperty('tooltip');
    const hover = await client.sendRequest(HoverRequest.type, {
      textDocument: { uri },
      position: { line: 1, character: 7 },
    });
    expect(hover).toBeNull();
  });

  it('says that a copy of a repository is not verified', async () => {
    const targets = [join(root, 'copy.prs')];
    answer = async (job) => ({
      ...(await resolveProject(job, readProjectSettings)),
      files: new Map([
        [
          join(root, 'main.prs'),
          { imports: [{ raw: '@acme/a', targets, isVerified: false }], findings: [], whoSet: [] },
        ],
      ]),
    });
    await open(`${META}@use @acme/a\n`);

    await until(async () => {
      const links = await client.sendRequest(DocumentLinkRequest.type, { textDocument: { uri } });
      expect(links).toMatchObject([{ tooltip: expect.stringContaining('Not verified') as string }]);
    });
    const hover = await client.sendRequest(HoverRequest.type, {
      textDocument: { uri },
      position: { line: 1, character: 7 },
    });
    expect(hover).toMatchObject({
      contents: { value: expect.stringContaining('Not verified') as string },
      range: { start: { line: 1, character: 5 }, end: { line: 1, character: 12 } },
    });
  });

  it('tells who sets a value, and nothing while a change is not resolved', async () => {
    write({ 'base.prs': `${META}@standards {\n  code: "a"\n}\n` });
    const text = `${META}@inherit ./base\n@standards {\n  code: "b"\n}\n`;
    await open(text);
    const hover = () =>
      client.sendRequest(HoverRequest.type, {
        textDocument: { uri },
        position: { line: 3, character: 3 },
      });
    await until(async () =>
      expect(await hover()).toMatchObject({
        contents: { value: expect.stringContaining('It replaces `base.prs:3`.') as string },
        range: { start: { line: 3, character: 2 }, end: { line: 3, character: 6 } },
      })
    );
    answer = () => new Promise(() => undefined);

    await change(2, `${text}# more\n`);

    expect(JSON.stringify(await hover())).not.toContain('base.prs');
  });

  it('waits for a saved file after the worker ended, and says it once', async () => {
    await open(`${META}@use ./missing\n`);
    await until(() => expect(codes()).toEqual(['PS2001']));
    answer = () => Promise.reject(new Error('gone'));

    await change(2, `${META}@use ./missing\n\n`);
    await until(() => expect(codes()).toEqual([]));
    const { length } = jobs;
    await change(3, `${META}@use ./missing\n\n\n`);
    await new Promise((done) => setTimeout(done, 700));
    const afterChange = jobs.length;
    answer = (job) => resolveProject(job, readProjectSettings);
    await client.sendNotification(DidChangeWatchedFilesNotification.type, { changes: [] });

    await until(() => expect(codes()).toEqual(['PS2001']));
    expect(afterChange).toBe(length);
    expect(logs.filter((message) => message.includes('it ended with an error'))).toHaveLength(1);
  });

  it('forgets a file which has no project any more, or is closed', async () => {
    await open(`${META}@use ./missing\n`);
    await until(() => expect(codes()).toEqual(['PS2001']));
    rmSync(join(root, 'promptscript.yaml'));

    await client.sendNotification(DidChangeWatchedFilesNotification.type, { changes: [] });
    await until(() => expect(codes()).toEqual([]));
    await client.sendNotification(DidCloseTextDocumentNotification.type, { textDocument: { uri } });

    const found = await client.sendRequest(DocumentLinkRequest.type, { textDocument: { uri } });
    expect(found).toEqual([]);
  });
});
