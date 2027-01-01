import { EventEmitter } from 'node:events';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { PassThrough } from 'node:stream';
import { pathToFileURL } from 'node:url';
import {
  FileChangeType,
  createConnection,
  createProtocolConnection,
  DefinitionRequest,
  DidChangeTextDocumentNotification,
  DidChangeWatchedFilesNotification,
  DidChangeWorkspaceFoldersNotification,
  DidCloseTextDocumentNotification,
  DidOpenTextDocumentNotification,
  DidSaveTextDocumentNotification,
  DocumentLinkRequest,
  HoverRequest,
  InitializedNotification,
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

/** A worker without a thread. The error "gone" ends it, another one is its answer. */
class FakeWorker extends EventEmitter implements WorkerLike {
  constructor(private readonly answer: Answer) {
    super();
  }
  postMessage(message: unknown): void {
    const { id, job } = message as JobMessage<ProjectJob>;
    this.answer(job).then(
      (result) => this.emit('message', { id, result }),
      ({ message: error }: Error) =>
        error === 'gone' ? this.emit('exit') : this.emit('message', { id, error })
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
  /** The open folders, or nothing when the client has none */
  let folders: string[] | null;
  let pauseMs: number;
  /** Runs while the server waits for the workspace folders */
  let beforeFolders: () => Promise<void>;

  beforeEach(() => {
    root = realpathSync.native(mkdtempSync(join(tmpdir(), 'prs-provider-')));
    uri = pathToFileURL(join(root, 'main.prs')).href;
    write({ 'promptscript.yaml': 'input: { entry: main.prs }', 'main.prs': META });
    [found, logs, jobs] = [undefined, [], []];
    [folders, pauseMs] = [['.'], 0];
    beforeFolders = () => Promise.resolve();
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

  async function open(text: string, { trusted = true, hasFolders = true } = {}): Promise<void> {
    const [toServer, toClient] = [new PassThrough(), new PassThrough()];
    startServer(
      createConnection(new StreamMessageReader(toServer), new StreamMessageWriter(toClient)),
      {
        start: () =>
          new FakeWorker((job) => {
            jobs.push(job);
            return answer(job);
          }),
        cacheDir: join(root, 'cache'),
        machine: () => ({
          cacheDir: join(root, 'cache'),
          replacesConfig: false,
          addsRegistries: false,
        }),
        debounceMs: 0,
        pauseMs,
      }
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
    client.onRequest(WorkspaceFoldersRequest.type, async () => {
      await beforeFolders();
      return (
        folders?.map((name) => ({
          uri: name.includes(':') ? name : pathToFileURL(join(root, name)).href,
          name: 'work',
        })) ?? null
      );
    });
    client.listen();
    await client.sendRequest(InitializeRequest.type, {
      capabilities: { workspace: { workspaceFolders: hasFolders } },
      processId: null,
      rootUri: null,
      initializationOptions: { trusted },
    } as InitializeParams);
    await client.sendNotification(InitializedNotification.type, {});
    await client.sendNotification(DidOpenTextDocumentNotification.type, {
      textDocument: { uri, languageId: 'promptscript', version: 1, text },
    });
  }

  const openOther = (text: string): Promise<void> =>
    client.sendNotification(DidOpenTextDocumentNotification.type, {
      textDocument: {
        uri: pathToFileURL(join(root, 'other.prs')).href,
        languageId: 'promptscript',
        version: 1,
        text,
      },
    });
  /** From now on a result is ready, but the worker sends it only after `finish`. */
  function holdAnswers(): { ready: Promise<void>; finish: () => void } {
    let [setReady, finish] = [(): void => undefined, (): void => undefined];
    const ready = new Promise<void>((done) => (setReady = done));
    const isOver = new Promise<void>((done) => (finish = done));
    answer = async (job) => {
      const result = await resolveProject(job, readProjectSettings);
      setReady();
      await isOver;
      return result;
    };
    return { ready, finish };
  }
  const change = (version: number, text: string): Promise<void> =>
    client.sendNotification(DidChangeTextDocumentNotification.type, {
      textDocument: { uri, version },
      contentChanges: [{ text }],
    });
  /** The client names a file or folder which was changed. */
  const changed = (name: string, type: FileChangeType = FileChangeType.Created): Promise<void> =>
    client.sendNotification(DidChangeWatchedFilesNotification.type, {
      changes: [{ uri: pathToFileURL(join(root, name)).href, type }],
    });
  const definition = (line: number): Promise<unknown> =>
    client.sendRequest(DefinitionRequest.type, {
      textDocument: { uri },
      position: { line, character: 7 },
    });
  const at = (name: string): { uri: string } => ({ uri: pathToFileURL(join(root, name)).href });
  const until = (check: () => void): Promise<void> => vi.waitFor(check, 5000);
  const codes = (): unknown[] | undefined => found?.map(({ code }) => code);

  it('has the findings and links of the newest text', async () => {
    write({ 'registry/@core/base.prs': META });
    await open(`${META}@use ./missing\n`);
    await until(() => expect(codes()).toEqual(['PS2001']));

    await change(2, `${META}@use @core/base\n`);

    // Only a second result knows it
    await until(async () =>
      expect(await definition(1)).toMatchObject([at('registry/@core/base.prs')])
    );
    await until(() => expect(found).toEqual([]));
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

    await changed('later.prs');

    await until(() => expect(codes()).toEqual([]));
  });

  it('sees a folder which was renamed or deleted', async () => {
    write({ 'parts/a.prs': META });
    await open(`${META}@use ./v1.0/a\n`);
    await until(() => expect(codes()).toEqual(['PS2001']));
    renameSync(join(root, 'parts'), join(root, 'v1.0'));

    await changed('v1.0');

    await until(() => expect(codes()).toEqual([]));
    rmSync(join(root, 'v1.0'), { recursive: true });
    await changed('v1.0', FileChangeType.Deleted);
    await until(() => expect(codes()).toEqual(['PS2001']));
  });

  it('sees a folder with a dot in its name which was deleted', async () => {
    write({ 'parts.old/a.prs': META });
    await open(`${META}@use ./parts.old/a\n@use ./missing\n`);
    await until(() => expect(codes()).toEqual(['PS2001']));
    rmSync(join(root, 'parts.old'), { recursive: true });

    await changed('parts.old', FileChangeType.Deleted);

    await until(() => expect(codes()).toEqual(['PS2001', 'PS2001']));
  });

  it('sees a workspace folder which was added', async () => {
    folders = [];
    await open(`${META}@use ./missing\n`);
    await until(() => expect(codes()).toEqual([]));
    folders = ['.'];

    await client.sendNotification(DidChangeWorkspaceFoldersNotification.type, {
      event: { added: [], removed: [] },
    });

    await until(() => expect(codes()).toEqual(['PS2001']));
  });

  it.each<[string, string[] | null, boolean]>([
    ['without an open folder', null, true],
    ['in a folder which is not on this computer', ['vscode-vfs://github/o/r'], true],
    ['when the client has no workspace folders', ['.'], false],
  ])('resolves nothing %s', async (_, given, hasFolders) => {
    folders = given;

    await open(`${META}@use ./missing\n`, { hasFolders });
    await until(() => expect(codes()).toEqual([]));
    await definition(1);

    expect(jobs).toEqual([]);
  });

  it('forgets a file which was closed, also while its project is resolved', async () => {
    write({ 'other.prs': META });
    await open(`${META}@use ./other\n@use ./missing\n`);
    await until(() => expect(codes()).toEqual(['PS2001']));
    const { ready, finish } = holdAnswers();
    await openOther(META);
    await ready;
    // No newer job takes the place of this one
    beforeFolders = () => new Promise(() => undefined);

    await client.sendNotification(DidCloseTextDocumentNotification.type, { textDocument: { uri } });
    await until(() => expect(codes()).toEqual([]));
    const told: string[] = [];
    client.onNotification(PublishDiagnosticsNotification.type, ({ uri: file }) => {
      told.push(file);
    });
    finish();

    // The closed file comes first in the result
    await until(() => expect(told).toEqual([at('other.prs')].map(({ uri: file }) => file)));
    expect(logs).toEqual([]);
  });

  it('forgets a file whose workspace folder is gone, also while its project is resolved', async () => {
    write({ 'registry/@core/base.prs': META });
    await open(`${META}@use @core/base\n@use ./missing\n`);
    await until(() => expect(codes()).toEqual(['PS2001']));
    const before = await definition(1);
    const { ready, finish } = holdAnswers();
    await change(2, `${META}@use @core/base\n@use ./missing\n# more\n`);
    await ready;
    folders = [];
    await client.sendNotification(DidChangeWorkspaceFoldersNotification.type, {
      event: { added: [], removed: [] },
    });
    await until(() => expect(codes()).toEqual([]));

    finish();

    expect(before).toMatchObject([at('registry/@core/base.prs')]);
    expect(await definition(1)).toEqual([]);
  });

  it('forgets a file which the project does not use any more', async () => {
    await open(`${META}@use ./missing\n`);
    await until(() => expect(codes()).toEqual(['PS2001']));
    write({ 'promptscript.yaml': 'input: { entry: other.prs }', 'other.prs': META });

    await changed('promptscript.yaml', FileChangeType.Changed);

    await until(() => expect(codes()).toEqual([]));
  });

  it('does not run for a file which is not one of a project', async () => {
    await open(`${META}@use ./missing\n`);
    await until(() => expect(codes()).toEqual(['PS2001']));
    const unsaved = 'untitled:Untitled-1';
    await client.sendNotification(DidOpenTextDocumentNotification.type, {
      textDocument: { uri: unsaved, languageId: 'promptscript', version: 1, text: META },
    });
    await until(() => expect(jobs).toHaveLength(2));

    await changed('image.png');
    await client.sendNotification(DidSaveTextDocumentNotification.type, {
      textDocument: { uri: unsaved },
    });
    await definition(1);

    expect(jobs).toHaveLength(2);
  });

  it('runs again by itself when the pause of a stopped project is over', async () => {
    pauseMs = 200;
    answer = () => Promise.reject(new Error('gone'));
    await open(`${META}@use ./missing\n`);
    await until(() => expect(logs.join()).toContain('it ended with an error'));
    answer = (job) => resolveProject(job, readProjectSettings);

    await changed('main.prs', FileChangeType.Changed);

    await until(() => expect(codes()).toEqual(['PS2001']));
    expect(jobs).toHaveLength(2);
  });

  it('keeps the pause when the project was changed before the stop', async () => {
    pauseMs = 300;
    let end = (): void => undefined;
    answer = () =>
      new Promise((_, reject) => {
        end = () => reject(new Error('gone'));
      });
    await open(`${META}@use ./missing\n`);
    await until(() => expect(jobs).toHaveLength(1));
    await change(2, `${META}@use ./missing\n@unknwn { a: 1 }\n`);
    // The server sends it later than it starts a project
    await until(() => expect(codes()).toEqual(['PS019']));
    answer = (job) => resolveProject(job, readProjectSettings);

    end();
    await until(() => expect(logs.join()).toContain('it ended with an error'));
    const { length } = jobs;

    // It runs again by itself after the pause
    await until(() => expect(codes()).toEqual(['PS019', 'PS2001']));
    expect([length, jobs.length]).toEqual([1, 2]);
  });

  it('tries a stopped project without a result again when a skill is saved', async () => {
    answer = () => Promise.reject(new Error('gone'));
    await open(`${META}@use ./missing\n`);
    await until(() => expect(logs.join()).toContain('it ended with an error'));
    answer = (job) => resolveProject(job, readProjectSettings);

    await changed('skills/one/SKILL.md', FileChangeType.Changed);

    await until(() => expect(codes()).toEqual(['PS2001']));
  });

  // The user root may read everything, and Windows has no such rights
  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'leaves out only the file whose folder nobody may read',
    async () => {
      write({ 'closed/x.prs': META });
      chmodSync(join(root, 'closed'), 0o000);
      const main = uri;
      uri = pathToFileURL(join(root, 'closed/x.prs')).href;
      await open(META);
      await client.sendNotification(DidOpenTextDocumentNotification.type, {
        textDocument: {
          uri: main,
          languageId: 'promptscript',
          version: 1,
          text: `${META}@use ./missing\n`,
        },
      });

      await until(() => expect(codes()).toEqual(['PS2001']));
      chmodSync(join(root, 'closed'), 0o700);

      expect([...jobs.at(-1)!.texts.keys()]).toEqual([join(root, 'main.prs')]);
    }
  );

  it('starts nothing before the user trusts the workspace', async () => {
    await open(`${META}@use ./missing\n`, { trusted: false });
    await changed('main.prs');
    // The server sends it later than it starts a project
    await until(() => expect(codes()).toEqual([]));
    await definition(1);
    const before = jobs.length;

    await client.sendNotification(TRUSTED_NOTIFICATION);

    await until(() => expect(codes()).toEqual(['PS2001']));
    expect(before).toBe(0);
  });

  it.each([[['app', '.']], [['.', 'app']]])(
    'opens the right file when one workspace folder is in another: %j',
    async (names) => {
      folders = names;
      write({
        'app/promptscript.yaml': 'input: { entry: x.prs }',
        'app/x.prs': META,
        'app/registry/@core/base.prs': META,
        'app/app/registry/@core/base.prs': META,
      });
      uri = pathToFileURL(join(root, 'app/x.prs')).href;

      await open(`${META}@use @core/base\n`);

      await until(async () =>
        expect(await definition(1)).toMatchObject([at('app/registry/@core/base.prs')])
      );
    }
  );

  it('opens the file of a registry, and the skills of a folder', async () => {
    const skill = (name: string): string => `---\nname: ${name}\ndescription: d\n---\nText\n`;
    write({
      'registry/@core/base.prs': META,
      'all/one/SKILL.md': skill('one'),
      'all/two/SKILL.md': skill('two'),
    });
    await open(`${META}@use @core/base\n@use ./all\n`);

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
    // The cache is out of the workspace
    folders = ['work'];
    uri = pathToFileURL(join(root, 'work/main.prs')).href;
    const targets = [join(root, 'copy.prs')];
    answer = async (job) => ({
      ...(await resolveProject(job, readProjectSettings)),
      files: new Map([
        [
          join(root, 'work/main.prs'),
          {
            imports: ['@acme/a', './copy'].map((raw) => ({ raw, targets, isVerified: false })),
            findings: [],
            whoSet: [],
          },
        ],
      ]),
    });
    write({
      'copy.prs': META,
      'work/promptscript.yaml': 'input: { entry: main.prs }',
      'work/main.prs': META,
    });
    await open(`${META}@use @acme/a\n@use ./copy\n`);

    await until(async () => {
      const links = await client.sendRequest(DocumentLinkRequest.type, { textDocument: { uri } });
      const tooltip = expect.stringContaining('Not verified') as string;
      expect(links).toMatchObject([{ tooltip }, { tooltip }]);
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

  describe('in a file of a copy', () => {
    const VENDORED = '.promptscript/vendor/github.com/acme/a';

    /** The note in the hover and in the link of the import in the second line. */
    async function notes(): Promise<string[]> {
      const at = { textDocument: { uri }, position: { line: 1, character: 7 } };
      const hover = await client.sendRequest(HoverRequest.type, at);
      const [link] = (await client.sendRequest(DocumentLinkRequest.type, at)) ?? [];
      expect(link?.target).toBeDefined();
      return [JSON.stringify(hover), link?.tooltip ?? ''].map((text) => text.slice(0, 200));
    }
    const isNoted = [
      expect.stringContaining('Not verified'),
      expect.stringContaining('Not verified'),
    ];

    it.each([
      ['the cache, without a project', 'cache/checkouts/a', 'other', {}],
      ['the cache, which is the workspace', 'cache/checkouts/a', 'cache/checkouts/a', {}],
      ['a vendored copy', VENDORED, '.', {}],
      [
        'a vendored copy with a config',
        VENDORED,
        '.',
        { [`${VENDORED}/promptscript.yaml`]: 'input: { entry: x.prs }' },
      ],
    ])('says that the next import is not verified: %s', async (_, copy, workspace, more) => {
      write({
        'other/x.txt': '',
        [`${copy}/x.prs`]: META,
        [`${copy}/next.prs`]: META,
        ...more,
      });
      folders = [workspace];
      uri = pathToFileURL(join(root, copy, 'x.prs')).href;

      await open(`${META}@use ./next\n`);

      expect(await notes()).toEqual(isNoted);
    });

    it('says it also after the project was resolved', async () => {
      const text = `${META}@use ./next\n@use ./missing\n`;
      write({
        'cache/a/promptscript.yaml': 'input: { entry: x.prs }',
        'cache/a/x.prs': text,
        'cache/a/next.prs': META,
      });
      folders = ['cache/a'];
      uri = pathToFileURL(join(root, 'cache/a/x.prs')).href;

      await open(text);
      await until(() => expect(codes()).toEqual(['PS2001']));

      expect(await notes()).toEqual(isNoted);
    });

    it('says it without trust, and nothing about a file of the project', async () => {
      write({ [`${VENDORED}/x.prs`]: META, 'next.prs': META });

      await open(`${META}@use ./${VENDORED}/x\n`, { trusted: false });
      const copy = await notes();
      await change(2, `${META}@use ./next\n`);

      expect(copy).toEqual(isNoted);
      expect(await notes()).toEqual(['null', '']);
    });
  });

  it('waits for a file of the project after the worker ended, and tells it each time', async () => {
    await open(`${META}@use ./missing\n`);
    await until(() => expect(codes()).toEqual(['PS2001']));
    answer = () => Promise.reject(new Error('gone'));
    await change(2, `${META}@use ./missing\n\n`);
    await until(() => expect(codes()).toEqual([]));
    const { length } = jobs;

    await changed('image.png');
    await change(3, `${META}@use ./missing\n@unknwn { a: 1 }\n`);
    // The server sends it later than it starts a project
    await until(() => expect(codes()).toEqual(['PS019']));
    const afterChange = jobs.length;
    answer = (job) => resolveProject(job, readProjectSettings);
    await client.sendNotification(DidSaveTextDocumentNotification.type, { textDocument: { uri } });
    await until(() => expect(codes()).toEqual(['PS019', 'PS2001']));
    answer = () => Promise.reject(new Error('gone'));
    await change(4, `${META}@use ./missing\n`);

    await until(() =>
      expect(logs.filter((message) => message.includes('it ended with an error'))).toHaveLength(2)
    );
    expect(afterChange).toBe(length);
  });

  it('forgets a file which has no project any more', async () => {
    await open(`${META}@use ./missing\n`);
    await until(() => expect(codes()).toEqual(['PS2001']));
    rmSync(join(root, 'promptscript.yaml'));

    await changed('promptscript.yaml', FileChangeType.Deleted);

    await until(() => expect(codes()).toEqual([]));
  });

  it('says that a config can not be read, without a part of it', async () => {
    write({ 'promptscript.yaml': 'token: "made-up\n' });

    await open(META);

    await until(() => expect(logs.join()).toContain('can not read its configuration'));
    await change(2, `${META}# more\n`);
    await until(() => expect(jobs).toHaveLength(2));
    await definition(1);

    expect(logs.join()).not.toContain('made-up');
    // It is said once
    expect(logs).toHaveLength(1);
  });
});
