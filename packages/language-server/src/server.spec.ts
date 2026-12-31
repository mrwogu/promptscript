import { PassThrough } from 'node:stream';
import {
  CompletionRequest,
  createConnection,
  createProtocolConnection,
  DidChangeConfigurationNotification,
  DidChangeTextDocumentNotification,
  DidCloseTextDocumentNotification,
  DidOpenTextDocumentNotification,
  DocumentFormattingRequest,
  DocumentSymbolRequest,
  InitializeRequest,
  PublishDiagnosticsNotification,
  ShowMessageRequest,
  ShutdownRequest,
  StreamMessageReader,
  StreamMessageWriter,
  type CompletionItem,
  type DocumentSymbol,
  type InitializeParams,
  type PublishDiagnosticsParams,
} from 'vscode-languageserver/node.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as completion from './completion.js';
import * as diagnostics from './diagnostics.js';
import { startServer } from './server.js';

const URI = 'file:///work/project.prs';
const META = '@meta {\n  id: "a"\n  syntax: "1.4.0"\n}\n';

async function connect(initializationOptions?: unknown, capabilities: object = {}) {
  const toServer = new PassThrough();
  const toClient = new PassThrough();
  const server = createConnection(
    new StreamMessageReader(toServer),
    new StreamMessageWriter(toClient)
  );
  const errors = vi.spyOn(server.console, 'error');
  startServer(server);

  const client = createProtocolConnection(
    new StreamMessageReader(toClient),
    new StreamMessageWriter(toServer)
  );
  const published: PublishDiagnosticsParams[] = [];
  client.onNotification(PublishDiagnosticsNotification.type, (params) => {
    published.push(params);
  });
  const warnings: string[] = [];
  client.onRequest(ShowMessageRequest.type, ({ message }) => {
    warnings.push(message);
    return null;
  });
  client.listen();
  const initialized = await client.sendRequest(InitializeRequest.type, {
    capabilities,
    processId: null,
    rootUri: null,
    initializationOptions,
  } as InitializeParams);

  const open = (text: string): Promise<void> =>
    client.sendNotification(DidOpenTextDocumentNotification.type, {
      textDocument: { uri: URI, languageId: 'promptscript', version: 1, text },
    });
  const change = (version: number, text: string): Promise<void> =>
    client.sendNotification(DidChangeTextDocumentNotification.type, {
      textDocument: { uri: URI, version },
      contentChanges: [{ text }],
    });
  const next = async (count: number): Promise<PublishDiagnosticsParams> => {
    await vi.waitFor(() => expect(published.length).toBeGreaterThanOrEqual(count), 5000);
    return published[count - 1]!;
  };
  return {
    server,
    client,
    capabilities: initialized.capabilities,
    published,
    warnings,
    errors,
    open,
    change,
    next,
  };
}

function requestFormat({ client }: Awaited<ReturnType<typeof connect>>) {
  return client.sendRequest(DocumentFormattingRequest.type, {
    textDocument: { uri: URI },
    options: { tabSize: 2, insertSpaces: true },
  });
}

describe('startServer', () => {
  let session: Awaited<ReturnType<typeof connect>> | undefined;

  afterEach(async () => {
    await session?.client.sendRequest(ShutdownRequest.type);
    session?.client.dispose();
    session = undefined;
    vi.restoreAllMocks();
  });

  it('offers outline and format', async () => {
    session = await connect();

    expect(session.capabilities).toMatchObject({
      documentSymbolProvider: true,
      documentFormattingProvider: true,
    });
  });

  it('publishes once for the newest text of fast changes', async () => {
    session = await connect();
    await session.open('@meta {');
    await session.change(2, META);
    await session.change(3, `${META}@identty { a: "b" }\n`);

    const params = await session.next(1);

    expect(params.version).toBe(3);
    expect(params.diagnostics.map((found) => found.code)).toEqual(['PS019']);
    expect(session.published).toHaveLength(1);
  });

  it('clears the diagnostics of a closed file and drops its pending run', async () => {
    session = await connect();
    await session.open('@meta {');
    await session.client.sendNotification(DidCloseTextDocumentNotification.type, {
      textDocument: { uri: URI },
    });
    await session.next(1);
    await new Promise((resolve) => setTimeout(resolve, 300));

    expect(session.published).toEqual([{ uri: URI, diagnostics: [] }]);
  });

  it('turns diagnostics off and on with the setting', async () => {
    session = await connect({ diagnostics: { enable: false } });
    await session.open('@meta {');
    expect((await session.next(1)).diagnostics).toEqual([]);

    const configure = (enable: boolean): Promise<void> =>
      session!.client.sendNotification(DidChangeConfigurationNotification.type, {
        settings: { promptscript: { diagnostics: { enable } } },
      });
    await configure(false);
    await configure(true);
    expect((await session.next(2)).diagnostics).toHaveLength(1);
    await configure(false);
    expect((await session.next(3)).diagnostics).toEqual([]);
  });

  it('keeps running and checks again after the analysis threw', async () => {
    session = await connect();
    vi.spyOn(diagnostics, 'diagnose').mockImplementationOnce(() => {
      throw new Error('boom');
    });
    await session.open('@meta {');

    expect((await session.next(1)).diagnostics).toEqual([]);
    expect(session.errors).toHaveBeenCalledWith(expect.stringContaining('boom'));
    await session.change(2, '@meta {');
    expect((await session.next(2)).diagnostics).toHaveLength(1);
  });

  it('drops the findings of a text which changed while they were computed', async () => {
    session = await connect();
    const changes: Promise<void>[] = [];
    vi.spyOn(diagnostics, 'diagnose').mockImplementationOnce(() => {
      changes.push(session!.change(2, META));
      return [];
    });
    await session.open('@meta {');

    expect((await session.next(1)).version).toBe(2);
    await Promise.all(changes);
    expect(session.published).toHaveLength(1);
  });

  it('keeps running when findings or a warning cannot be sent', async () => {
    session = await connect();
    const sent = vi.spyOn(session.server, 'sendDiagnostics').mockRejectedValue(new Error('gone'));
    vi.spyOn(session.server.window, 'showWarningMessage').mockRejectedValue(new Error('closed'));
    await session.open('@meta{id:"keep" id:"replace" syntax:"1.4.0"}');
    await session.client.sendRequest(DocumentFormattingRequest.type, {
      textDocument: { uri: URI },
      options: { tabSize: 2, insertSpaces: true },
    });
    await vi.waitFor(() => expect(sent).toHaveBeenCalled());
    await session.client.sendNotification(DidCloseTextDocumentNotification.type, {
      textDocument: { uri: URI },
    });

    await vi.waitFor(() => expect(session!.errors).toHaveBeenCalledTimes(3));
    expect(session.errors).toHaveBeenCalledWith(expect.stringContaining('gone'));
    expect(session.errors).toHaveBeenCalledWith(expect.stringContaining('closed'));
  });

  it('reads a configuration without settings as the default', async () => {
    session = await connect({ diagnostics: { enable: false } });
    await session.open('@meta {');
    await session.next(1);
    await session.client.sendNotification(DidChangeConfigurationNotification.type, {
      settings: null,
    });

    expect((await session.next(2)).diagnostics).toHaveLength(1);
  });

  it('formats a document', async () => {
    session = await connect();
    await session.open('@meta{id:"a" syntax:"1.4.0"}');

    const edits = await session.client.sendRequest(DocumentFormattingRequest.type, {
      textDocument: { uri: URI },
      options: { tabSize: 2, insertSpaces: true },
    });

    expect(edits).toEqual([expect.objectContaining({ newText: META })]);
  });

  it('says why a document was not formatted', async () => {
    session = await connect();
    await session.open('@meta{id:"keep" id:"replace" syntax:"1.4.0"}');

    const edits = await session.client.sendRequest(DocumentFormattingRequest.type, {
      textDocument: { uri: URI },
      options: { tabSize: 2, insertSpaces: true },
    });

    expect(edits).toEqual([]);
    await vi.waitFor(() => expect(session!.warnings).toHaveLength(1));
    expect(session.warnings[0]).toContain('line 1, column');
  });

  it('keeps the text of the file out of the warning', async () => {
    session = await connect();
    await session.open('@meta{syntax:"1.4.0" "[Fix](x:y)":"a" "[Fix](x:y)":"b"}');

    await requestFormat(session);

    await vi.waitFor(() => expect(session!.warnings).toHaveLength(1));
    expect(session.warnings[0]).not.toMatch(/Fix|x:y|\[|\]/);
  });

  it('answers for a file address with a wrong percent code', async () => {
    session = await connect();
    const uri = 'file:///%E0%A4%A/x.prs';
    await session.client.sendNotification(DidOpenTextDocumentNotification.type, {
      textDocument: { uri, languageId: 'promptscript', version: 1, text: META },
    });

    await expect(
      session.client.sendRequest(DocumentSymbolRequest.type, { textDocument: { uri } })
    ).resolves.toHaveLength(1);
    await expect(
      session.client.sendRequest(DocumentFormattingRequest.type, {
        textDocument: { uri },
        options: { tabSize: 2, insertSpaces: true },
      })
    ).resolves.toEqual([]);
  });

  it('warns again after the file was closed', async () => {
    session = await connect();
    const lossy = '@meta{id:"keep" id:"replace" syntax:"1.4.0"}';

    await session.open(lossy);
    await requestFormat(session);
    await session.client.sendNotification(DidCloseTextDocumentNotification.type, {
      textDocument: { uri: URI },
    });
    await session.open(lossy);
    await requestFormat(session);

    await vi.waitFor(() => expect(session!.warnings).toHaveLength(2));
  });

  it('warns once per file until a format works or the message changes', async () => {
    session = await connect();
    const lossy = '@meta{id:"keep" id:"replace" syntax:"1.4.0"}';
    const format = () => requestFormat(session!);
    const warned = async (count: number): Promise<void> => {
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(session!.warnings).toHaveLength(count);
    };

    await session.open(lossy);
    await format();
    await format();
    await warned(1);
    await session.change(2, `\n${lossy}`);
    await format();
    await warned(2);
    await session.change(3, '@meta {');
    await format();
    await session.change(3, META);
    await format();
    await session.change(4, `\n${lossy}`);
    await format();
    await warned(3);
  });

  it('keeps the positions of an old outline inside the document', async () => {
    session = await connect();
    await session.open(`${META}@identity {\n  a: "b"\n}\n@standards {\n  a: "b"\n}\n`);
    const symbols = () =>
      session!.client.sendRequest(DocumentSymbolRequest.type, { textDocument: { uri: URI } });
    await symbols();
    await session.change(2, '@meta {\n  id: "');

    const kept = (await symbols()) as DocumentSymbol[];

    expect(kept.map((symbol) => symbol.name)).toEqual(['@meta', '@identity', '@standards']);
    for (const { range, selectionRange } of kept) {
      for (const position of [range.start, range.end, selectionRange.start, selectionRange.end]) {
        expect(position.line).toBeLessThanOrEqual(1);
        expect(position.character).toBeLessThanOrEqual(7);
      }
    }
  });

  it('keeps the last good outline while the text is broken', async () => {
    session = await connect();
    const symbols = async (): Promise<unknown> =>
      (
        await session!.client.sendRequest(DocumentSymbolRequest.type, {
          textDocument: { uri: URI },
        })
      )?.map((symbol) => symbol.name);

    await session.open('"""');
    expect(await symbols()).toEqual([]);
    await session.change(2, META);
    expect(await symbols()).toEqual(['@meta']);
    await session.change(3, `${META}@identity {\n  id: "`);
    expect(await symbols()).toEqual(['@meta']);
  });

  const complete = () =>
    session!.client.sendRequest(CompletionRequest.type, {
      textDocument: { uri: URI },
      position: { line: 0, character: 1 },
    });

  it.each([
    [{}, '@meta'],
    [{ textDocument: { completion: { completionItem: { snippetSupport: true } } } }, '@meta {'],
  ])('completes with what the client can insert: %j', async (capabilities, start) => {
    session = await connect(undefined, capabilities);
    await session.open('@');

    const items = (await complete()) as CompletionItem[];

    expect(session.capabilities.completionProvider?.triggerCharacters).toEqual(['@', '.']);
    expect(items[0]?.textEdit?.newText.split('\n')[0]).toBe(start);
  });

  it('keeps running after the completion threw', async () => {
    session = await connect();
    vi.spyOn(completion, 'completions').mockImplementationOnce(() => {
      throw new Error('boom');
    });
    await session.open('@');

    expect(await complete()).toEqual([]);
    expect(session.errors).toHaveBeenCalledWith(expect.stringContaining('boom'));
    expect(await complete()).not.toEqual([]);
  });

  it('answers with nothing for a document which is not open', async () => {
    session = await connect();
    const textDocument = { uri: 'file:///gone.prs' };

    expect(await session.client.sendRequest(DocumentSymbolRequest.type, { textDocument })).toEqual(
      []
    );
    expect(
      await session.client.sendRequest(DocumentFormattingRequest.type, {
        textDocument,
        options: { tabSize: 2, insertSpaces: true },
      })
    ).toEqual([]);
    expect(await complete()).toEqual([]);
  });
});
