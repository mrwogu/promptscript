import {
  TextDocuments,
  TextDocumentSyncKind,
  type Connection,
  type DocumentSymbol,
  type PublishDiagnosticsParams,
} from 'vscode-languageserver';
import { TextDocument } from 'vscode-languageserver-textdocument';
import { completions } from './completion.js';
import { diagnose } from './diagnostics.js';
import { formatEdits } from './format.js';
import { hoverAt, withWhoSet } from './hover.js';
import { NAVIGATION_CAPABILITIES, provideNavigation } from './navigation-provider.js';
import { clampSymbols, outline } from './outline.js';
import { NO_PROJECT, provideProjects, type ProjectOptions } from './project-provider.js';
import { splitLines } from './range.js';

const DEBOUNCE_MS = 200;
/** Long enough to read the changes which arrived while the findings were computed. */
const SETTLE_MS = 20;

interface Settings {
  diagnostics?: { enable?: boolean };
}

function fileNameOf(uri: string): string {
  try {
    return decodeURIComponent(uri);
  } catch {
    // A wrong percent code: the address itself still names the file
    return uri;
  }
}

/**
 * Connect the analysis functions to an LSP connection.
 *
 * @param options - How to resolve projects. Without it the server knows only single files
 */
export function startServer(connection: Connection, options?: ProjectOptions): void {
  const documents = new TextDocuments(TextDocument);
  const timers = new Map<string, NodeJS.Timeout>();
  /** The last outline without errors, kept while the text is broken. */
  const outlines = new Map<string, DocumentSymbol[]>();
  /** The refusal to format which was shown last, so that format on save does not repeat it. */
  const refusals = new Map<string, string>();
  let diagnosticsEnabled = true;
  let snippets = false;

  const report = (what: string, error: unknown): void => {
    connection.console.error(`${what} failed: ${String(error)}`);
  };

  // A client which is gone must not end the server with an unhandled rejection
  const send = (params: PublishDiagnosticsParams): void => {
    connection.sendDiagnostics(params).catch((error: unknown) => {
      report(`Sending the findings of ${params.uri}`, error);
    });
  };

  const cancel = (uri: string): void => {
    clearTimeout(timers.get(uri));
    timers.delete(uri);
  };

  const publish = (uri: string): void => {
    cancel(uri);
    // Only open documents are scheduled, closing one cancels its run
    const document = documents.get(uri)!;
    let diagnostics: ReturnType<typeof diagnose> = [];
    if (diagnosticsEnabled) {
      try {
        diagnostics = [
          ...diagnose(document.getText(), fileNameOf(uri)),
          ...projects.findingsOf(document),
        ];
      } catch (error) {
        // A half typed file must never stop the server
        connection.console.error(`Diagnostics of ${uri} failed: ${String(error)}`);
      }
    }
    const { version } = document;
    // Sent later, so that a waiting change cancels them: the client ignores the version
    timers.set(
      uri,
      setTimeout(() => send({ uri, version, diagnostics }), SETTLE_MS)
    );
  };

  // Every change cancels the pending run, so only the newest text is analysed
  const schedule = (uri: string): void => {
    cancel(uri);
    timers.set(
      uri,
      setTimeout(() => publish(uri), DEBOUNCE_MS)
    );
  };

  const projects = options ? provideProjects(connection, documents, options, schedule) : NO_PROJECT;
  const navigation = provideNavigation(connection, documents, projects);

  connection.onInitialize((params) => {
    projects.initialize(params);
    navigation.initialize(params);
    const { capabilities, initializationOptions } = params;
    snippets = capabilities.textDocument?.completion?.completionItem?.snippetSupport === true;
    const settings = (initializationOptions ?? {}) as Settings;
    diagnosticsEnabled = settings.diagnostics?.enable !== false;
    return {
      capabilities: {
        textDocumentSync: TextDocumentSyncKind.Incremental,
        documentSymbolProvider: true,
        documentFormattingProvider: true,
        hoverProvider: true,
        completionProvider: { triggerCharacters: ['@', '.'] },
        ...NAVIGATION_CAPABILITIES,
        workspace: { workspaceFolders: { supported: true, changeNotifications: true } },
      },
    };
  });

  connection.onInitialized(() => projects.initialized());

  connection.onDidChangeConfiguration(({ settings }) => {
    const { promptscript } = (settings ?? {}) as { promptscript?: Settings };
    const enabled = promptscript?.diagnostics?.enable !== false;
    if (enabled === diagnosticsEnabled) return;
    diagnosticsEnabled = enabled;
    for (const uri of documents.keys()) publish(uri);
  });

  documents.onDidChangeContent(({ document }) => schedule(document.uri));

  documents.onDidClose(({ document }) => {
    cancel(document.uri);
    outlines.delete(document.uri);
    refusals.delete(document.uri);
    send({ uri: document.uri, diagnostics: [] });
  });

  connection.onDocumentSymbol(({ textDocument }) => {
    const document = documents.get(textDocument.uri);
    if (!document) return [];
    const { symbols, complete } = outline(document.getText(), fileNameOf(document.uri));
    if (!complete) {
      const kept = outlines.get(document.uri);
      return kept ? clampSymbols(kept, splitLines(document.getText())) : symbols;
    }
    outlines.set(document.uri, symbols);
    return symbols;
  });

  connection.onCompletion(({ textDocument, position }) => {
    const document = documents.get(textDocument.uri);
    if (!document) return [];
    try {
      return completions(document, position, snippets);
    } catch (error) {
      connection.console.error(`Completion in ${textDocument.uri} failed: ${String(error)}`);
      return [];
    }
  });

  connection.onHover(({ textDocument, position }) => {
    const document = documents.get(textDocument.uri);
    if (!document) return undefined;
    const hover = hoverAt(document, position);
    const found = projects.whoSetAt(document, document.offsetAt(position));
    if (found) return withWhoSet(document, hover, found);
    return hover ?? navigation.hoverAt(document, position);
  });

  connection.onDocumentFormatting(({ textDocument }) => {
    const document = documents.get(textDocument.uri);
    if (!document) return [];
    const { edits, refusal, broken } = formatEdits(document.getText(), fileNameOf(document.uri));
    if (!refusal) {
      if (!broken) refusals.delete(document.uri);
    } else if (refusals.get(document.uri) !== refusal) {
      refusals.set(document.uri, refusal);
      Promise.resolve(
        connection.window.showWarningMessage(`PromptScript did not format this file. ${refusal}`)
      ).catch((error: unknown) => report('Showing a warning', error));
    }
    return edits;
  });

  connection.onShutdown(() => {
    projects.close();
    for (const uri of timers.keys()) cancel(uri);
  });

  documents.listen(connection);
  connection.listen();
}
