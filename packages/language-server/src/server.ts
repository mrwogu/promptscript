import {
  TextDocuments,
  TextDocumentSyncKind,
  type Connection,
  type DocumentSymbol,
} from 'vscode-languageserver';
import { TextDocument } from 'vscode-languageserver-textdocument';
import { diagnose } from './diagnostics.js';
import { formatEdits } from './format.js';
import { outline } from './outline.js';

const DEBOUNCE_MS = 200;

interface Settings {
  diagnostics?: { enable?: boolean };
}

function fileNameOf(uri: string): string {
  return decodeURIComponent(uri);
}

/** Connect the analysis functions to an LSP connection. */
export function startServer(connection: Connection): void {
  const documents = new TextDocuments(TextDocument);
  const timers = new Map<string, NodeJS.Timeout>();
  /** The last outline without errors, kept while the text is broken. */
  const outlines = new Map<string, DocumentSymbol[]>();
  let diagnosticsEnabled = true;

  const cancel = (uri: string): void => {
    clearTimeout(timers.get(uri));
    timers.delete(uri);
  };

  const publish = (uri: string): void => {
    cancel(uri);
    const document = documents.get(uri);
    if (!document) return;
    let diagnostics: ReturnType<typeof diagnose> = [];
    if (diagnosticsEnabled) {
      try {
        diagnostics = diagnose(document.getText(), fileNameOf(uri));
      } catch (error) {
        // A half typed file must never stop the server
        connection.console.error(`Diagnostics of ${uri} failed: ${String(error)}`);
      }
    }
    connection.sendDiagnostics({ uri, version: document.version, diagnostics });
  };

  // Every change cancels the pending run, so only the newest text is analysed
  const schedule = (uri: string): void => {
    cancel(uri);
    timers.set(
      uri,
      setTimeout(() => publish(uri), DEBOUNCE_MS)
    );
  };

  connection.onInitialize(({ initializationOptions }) => {
    const settings = (initializationOptions ?? {}) as Settings;
    diagnosticsEnabled = settings.diagnostics?.enable !== false;
    return {
      capabilities: {
        textDocumentSync: TextDocumentSyncKind.Incremental,
        documentSymbolProvider: true,
        documentFormattingProvider: true,
      },
    };
  });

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
    connection.sendDiagnostics({ uri: document.uri, diagnostics: [] });
  });

  connection.onDocumentSymbol(({ textDocument }) => {
    const document = documents.get(textDocument.uri);
    if (!document) return [];
    const { symbols, complete } = outline(document.getText(), fileNameOf(document.uri));
    if (!complete) return outlines.get(document.uri) ?? symbols;
    outlines.set(document.uri, symbols);
    return symbols;
  });

  connection.onDocumentFormatting(({ textDocument }) => {
    const document = documents.get(textDocument.uri);
    return document ? formatEdits(document.getText(), fileNameOf(document.uri)) : [];
  });

  connection.onShutdown(() => {
    for (const uri of timers.keys()) cancel(uri);
  });

  documents.listen(connection);
  connection.listen();
}
