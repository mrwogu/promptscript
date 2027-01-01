import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { pathToFileURL } from 'node:url';
import {
  createConnection,
  createProtocolConnection,
  DefinitionRequest,
  DidChangeTextDocumentNotification,
  DidCloseTextDocumentNotification,
  DidOpenTextDocumentNotification,
  DocumentLinkRequest,
  HoverRequest,
  InitializedNotification,
  InitializeRequest,
  LogMessageNotification,
  ReferencesRequest,
  ShowMessageNotification,
  ShowMessageRequest,
  StreamMessageReader,
  StreamMessageWriter,
  WorkspaceFoldersRequest,
  type InitializeParams,
  type Position,
  type ProtocolConnection,
} from 'vscode-languageserver/node.js';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startServer } from './server.js';

const TEXT = `@use ./base as b
@use ../../outside
@use @company/base
@standards {
  code: "x"
}
@extend standards {
  code: "y"
}
`;
const START = { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };

describe('navigation over LSP', () => {
  let root: string;
  let uri: string;
  let baseUri: string;
  let client: ProtocolConnection;
  let messages: unknown[];
  /** The open folders which the client names. */
  let folders: string[] | null;
  /** Runs while the server waits for the workspace folders. */
  let beforeFolders: () => Promise<void>;

  async function connect({ withFolders = true } = {}) {
    const [toServer, toClient] = [new PassThrough(), new PassThrough()];
    startServer(
      createConnection(new StreamMessageReader(toServer), new StreamMessageWriter(toClient))
    );
    client = createProtocolConnection(
      new StreamMessageReader(toClient),
      new StreamMessageWriter(toServer)
    );
    messages = [];
    beforeFolders = () => Promise.resolve();
    client.onNotification(ShowMessageNotification.type, (message) => {
      messages.push(message);
    });
    client.onNotification(LogMessageNotification.type, (message) => {
      messages.push(message);
    });
    client.onRequest(ShowMessageRequest.type, (message) => {
      messages.push(message);
      return null;
    });
    client.onRequest(WorkspaceFoldersRequest.type, async () => {
      await beforeFolders();
      return folders?.map((folder) => ({ uri: folder, name: 'project' })) ?? null;
    });
    client.listen();
    return client.sendRequest(InitializeRequest.type, {
      capabilities: { workspace: { workspaceFolders: withFolders } },
      processId: null,
      rootUri: pathToFileURL(join(root, 'project')).href,
    } as InitializeParams);
  }

  const open = (text: string, target = uri): Promise<void> =>
    client.sendNotification(DidOpenTextDocumentNotification.type, {
      textDocument: { uri: target, languageId: 'promptscript', version: 1, text },
    });
  const definition = (line: number, character: number, target = uri) =>
    client.sendRequest(DefinitionRequest.type, {
      textDocument: { uri: target },
      position: { line, character } as Position,
    });
  const links = (target = uri) =>
    client.sendRequest(DocumentLinkRequest.type, { textDocument: { uri: target } });

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'prs-navigation-')));
    mkdirSync(join(root, 'project', 'prs'), { recursive: true });
    const base = join(root, 'project', 'prs', 'base.prs');
    writeFileSync(base, '@identity {\n}\n');
    writeFileSync(join(root, 'project', 'shared.prs'), '@identity {\n}\n');
    writeFileSync(join(root, 'outside.prs'), '@identity {\n}\n');
    uri = pathToFileURL(join(root, 'project', 'prs', 'project.prs')).href;
    baseUri = pathToFileURL(base).href;
    folders = [pathToFileURL(join(root, 'project')).href];
  });

  afterEach(() => {
    client.dispose();
    rmSync(root, { recursive: true, force: true });
  });

  it('offers definition, references and links', async () => {
    const { capabilities } = await connect();

    expect(capabilities).toMatchObject({
      definitionProvider: true,
      referencesProvider: true,
      documentLinkProvider: {},
    });
  });

  it('opens the file of a local import', async () => {
    await connect();
    await open(TEXT);

    expect(await definition(0, 8)).toEqual([{ uri: baseUri, range: START }]);
  });

  it('gives nothing and says nothing for an import out of the project or of a registry', async () => {
    await connect();
    await open(TEXT);

    expect(await definition(1, 8)).toEqual([]);
    expect(await definition(2, 8)).toEqual([]);
    expect(messages).toEqual([]);
  });

  it('links only the paths which can be opened', async () => {
    await connect();
    await open(TEXT);

    expect(await links()).toEqual([
      {
        range: { start: { line: 0, character: 5 }, end: { line: 0, character: 11 } },
        target: baseUri,
      },
    ]);
  });

  it('gives no answer for a text which changed during the wait', async () => {
    await connect();
    await open(TEXT);
    let version = 1;
    beforeFolders = () =>
      client.sendNotification(DidChangeTextDocumentNotification.type, {
        textDocument: { uri, version: ++version },
        contentChanges: [{ text: '@use ./base as c\n' }],
      });

    expect(await definition(0, 8)).toEqual([]);
    expect(await links()).toEqual([]);
    expect(version).toBe(3);
  });

  it('gives no answer for a text which was closed and opened again during the wait', async () => {
    await connect();
    await open(TEXT);
    beforeFolders = async () => {
      await client.sendNotification(DidCloseTextDocumentNotification.type, {
        textDocument: { uri },
      });
      await open('@identity {\n}\n');
    };

    expect(await definition(0, 8)).toEqual([]);
    await client.sendNotification(DidCloseTextDocumentNotification.type, { textDocument: { uri } });
    await open(TEXT);
    expect(await links()).toEqual([]);
  });

  it('has no hover for an import of a text which changed during the wait', async () => {
    await connect();
    const folder = join(root, 'project/.promptscript/vendor/github.com/acme/a');
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'y.prs'), '@identity {\n}\n');
    const copy = pathToFileURL(join(folder, 'x.prs')).href;
    await open('@use ./y\n', copy);
    const at = { textDocument: { uri: copy }, position: { line: 0, character: 7 } };
    const before = await client.sendRequest(HoverRequest.type, at);
    beforeFolders = () =>
      client.sendNotification(DidChangeTextDocumentNotification.type, {
        textDocument: { uri: copy, version: 2 },
        contentChanges: [{ text: '@use ./y as c\n' }],
      });

    expect(JSON.stringify(before)).toContain('Not verified');
    expect(await client.sendRequest(HoverRequest.type, at)).toBeNull();
  });

  it('works after the client is ready, without a project', async () => {
    await connect();
    await client.sendNotification(InitializedNotification.type, {});
    await open(TEXT);

    expect(await definition(0, 8)).toEqual([{ uri: baseUri, range: START }]);
    const nothing = { textDocument: { uri }, position: { line: 5, character: 0 } };
    expect(await client.sendRequest(HoverRequest.type, nothing)).toBeNull();
  });

  it('has no links in a file without imports', async () => {
    await connect();
    await open('@identity {\n}\n');

    expect(await links()).toEqual([]);
  });

  it('stays in the folder of the file when the client has no workspace folders', async () => {
    await connect({ withFolders: false });
    await open('@use ../shared\n@use ./base\n');

    expect((await links())?.map(({ target }) => target)).toEqual([baseUri]);
  });

  it.each([
    ['no open folder', null],
    ['a folder which is not on this machine', ['vscode-vfs://github/o/r']],
  ])('stays in the folder of the file with %s', async (_name, given) => {
    await connect();
    folders = given;
    await open('@use ../shared\n@use ./base\n');

    expect((await links())?.map(({ target }) => target)).toEqual([baseUri]);
  });

  it('knows the names of a text which is not saved, but no files', async () => {
    await connect();
    const unsaved = 'untitled:Untitled-1';
    await open(TEXT, unsaved);

    expect(await links(unsaved)).toEqual([]);
    expect(await definition(6, 10, unsaved)).toEqual([
      {
        uri: unsaved,
        range: { start: { line: 3, character: 1 }, end: { line: 3, character: 10 } },
      },
    ]);
  });

  it('finds references with and without the declaration', async () => {
    await connect();
    await open(TEXT);
    const lines = async (includeDeclaration: boolean): Promise<number[] | undefined> =>
      (
        await client.sendRequest(ReferencesRequest.type, {
          textDocument: { uri },
          position: { line: 3, character: 4 },
          context: { includeDeclaration },
        })
      )?.map(({ range }) => range.start.line);

    expect(await lines(true)).toEqual([3, 6]);
    expect(await lines(false)).toEqual([6]);
  });

  it('keeps the names while the text is broken and forgets them when it is closed', async () => {
    await connect();
    const text = `${TEXT}@extend standards.code {\n}\n`;
    await open(text);
    await links();
    // Without its "{" the parser does not see the fields of the block
    const broken = text.replaceAll('@standards {', '# new\n@standards');
    await client.sendNotification(DidChangeTextDocumentNotification.type, {
      textDocument: { uri, version: 2 },
      contentChanges: [{ text: broken }],
    });
    const found = await definition(10, 19);
    expect(found).toMatchObject([{ range: { start: { line: 5, character: 2 } } }]);

    await client.sendNotification(DidCloseTextDocumentNotification.type, { textDocument: { uri } });
    await open(broken);

    expect(await definition(10, 19)).toEqual([]);
  });

  it('shows the short text of a block', async () => {
    const { capabilities } = await connect();
    await open(TEXT);
    const at = { textDocument: { uri }, position: { line: 3, character: 4 } };

    expect(capabilities.hoverProvider).toBe(true);
    expect(await client.sendRequest(HoverRequest.type, at)).toMatchObject({
      contents: { kind: 'markdown' },
      range: { start: { line: 3, character: 1 }, end: { line: 3, character: 10 } },
    });
    const textDocument = { uri: 'file:///gone.prs' };
    expect(await client.sendRequest(HoverRequest.type, { ...at, textDocument })).toBeNull();
  });

  it('answers with nothing for a document which is not open', async () => {
    await connect();
    const gone = 'file:///gone.prs';

    expect(await definition(0, 0, gone)).toEqual([]);
    expect(await links(gone)).toEqual([]);
    expect(
      await client.sendRequest(ReferencesRequest.type, {
        textDocument: { uri: gone },
        position: START.start,
        context: { includeDeclaration: true },
      })
    ).toEqual([]);
  });
});
