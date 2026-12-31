import { pathToFileURL } from 'node:url';
import type {
  Connection,
  InitializeParams,
  Location,
  ServerCapabilities,
  TextDocuments,
} from 'vscode-languageserver';
import type { TextDocument } from 'vscode-languageserver-textdocument';
import { filePathOf, localImportTarget } from './local-import.js';
import {
  definitionsAt,
  placeAt,
  readNavigation,
  referencesAt,
  type ImportPlace,
  type Navigation,
} from './navigation.js';
import type { OffsetRange } from '@promptscript/parser';

export const NAVIGATION_CAPABILITIES = {
  definitionProvider: true,
  referencesProvider: true,
  documentLinkProvider: {},
} satisfies ServerCapabilities;

const FILE_START = { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };

/** Answer the requests for definitions, references and links. */
export function provideNavigation(
  connection: Connection,
  documents: TextDocuments<TextDocument>
): { initialize(params: InitializeParams): void } {
  const known = new Map<string, { document: TextDocument; version: number; read: Navigation }>();
  /** The last text without errors of each document. */
  const good = new Map<string, Navigation>();
  let hasFolders = false;

  const navigationOf = (document: TextDocument): Navigation => {
    const { uri, version } = document;
    const last = known.get(uri);
    if (last?.document === document && last.version === version) return last.read;
    const read = readNavigation(document.getText(), good.get(uri));
    if (read.complete) good.set(uri, read);
    known.set(uri, { document, version, read });
    return read;
  };

  /** The text can change or be closed during a wait, and then an answer is for another one. */
  const isCurrent = (document: TextDocument, version: number): boolean =>
    documents.get(document.uri) === document && document.version === version;

  /** The open folders. Without one, an import can only lead to files next to its file or below. */
  const foldersNow = async (): Promise<string[]> => {
    const folders = hasFolders ? await connection.workspace.getWorkspaceFolders() : null;
    return (folders ?? []).flatMap(({ uri }) => filePathOf(uri) ?? []);
  };

  const targetOf = (
    { path }: ImportPlace,
    { uri }: TextDocument,
    folders: readonly string[]
  ): string | undefined => {
    const file = filePathOf(uri);
    const target = file && localImportTarget(path, file, folders);
    return target && pathToFileURL(target).href;
  };

  const rangeIn = (document: TextDocument, { start, end }: OffsetRange) => ({
    start: document.positionAt(start),
    end: document.positionAt(end),
  });
  const locationIn = (document: TextDocument, place: OffsetRange): Location => ({
    uri: document.uri,
    range: rangeIn(document, place),
  });

  connection.onDefinition(async ({ textDocument, position }) => {
    const document = documents.get(textDocument.uri);
    if (!document) return [];
    const { version } = document;
    const read = navigationOf(document);
    const offset = document.offsetAt(position);
    const found = placeAt(read.imports, offset);
    if (!found) return definitionsAt(read, offset).map((place) => locationIn(document, place));
    const folders = await foldersNow();
    if (!isCurrent(document, version)) return [];
    const uri = targetOf(found, document, folders);
    return uri ? [{ uri, range: FILE_START }] : [];
  });

  connection.onReferences(({ textDocument, position, context }) => {
    const document = documents.get(textDocument.uri);
    if (!document) return [];
    return referencesAt(
      navigationOf(document),
      document.offsetAt(position),
      context.includeDeclaration
    ).map((place) => locationIn(document, place));
  });

  connection.onDocumentLinks(async ({ textDocument }) => {
    const document = documents.get(textDocument.uri);
    if (!document) return [];
    const { version } = document;
    const { imports } = navigationOf(document);
    if (imports.length === 0) return [];
    const folders = await foldersNow();
    // The client asks again for the new text
    if (!isCurrent(document, version)) return [];
    return imports.flatMap((place) => {
      const target = targetOf(place, document, folders);
      return target ? [{ range: rangeIn(document, place), target }] : [];
    });
  });

  documents.onDidClose(({ document: { uri } }) => {
    known.delete(uri);
    good.delete(uri);
  });

  return {
    initialize({ capabilities }) {
      hasFolders = capabilities.workspace?.workspaceFolders === true;
    },
  };
}
