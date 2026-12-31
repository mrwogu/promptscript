import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import type {
  Connection,
  Diagnostic,
  InitializeParams,
  TextDocuments,
} from 'vscode-languageserver';
import type { TextDocument } from 'vscode-languageserver-textdocument';
import { filePathOf } from './local-import.js';
import type { OpenFileResult, ProjectImport } from './open-file-result.js';
import { isInside, projectPlaceOf, realPathIn, type ProjectPlace } from './project-place.js';
import { splitLines } from './range.js';
import type { WhoSet } from './who-set.js';
import type { ProjectJob, ProjectResult } from './resolve-project.js';
import { WorkerHost, type StopReason, type WorkerLike } from './worker-host.js';

/** The client sends it when the user trusts the workspace. */
export const TRUSTED_NOTIFICATION = 'promptscript/trusted';

/** Longer than the one of the file alone, since a project is more work. */
const DEBOUNCE_MS = 400;
/** The resolver stops itself after 10 s, except in the middle of a large step. */
const LIMIT_MS = 15_000;

const REASONS: Readonly<Record<StopReason, string>> = {
  time: 'it took too long',
  memory: 'it needs too much memory',
  crash: 'it ended with an error',
};

/** Where an import leads, for the client. */
export interface ImportLink {
  readonly uris: readonly string[];
  readonly isVerified: boolean;
}

/** What the project tells about open files. Everything is of the newest result. */
export interface ProjectAnswers {
  initialize(params: InitializeParams): void;
  findingsOf(document: TextDocument): Diagnostic[];
  linkOf(document: TextDocument, raw: string): ImportLink | undefined;
  /** Only when no file changed since the result, since each change can move the places. */
  whoSetAt(document: TextDocument, offset: number): WhoSet | undefined;
  close(): void;
}

interface OpenFile {
  readonly document: TextDocument;
  readonly text: string;
  readonly place: ProjectPlace;
  /** The number of changes in all files when the text was read */
  readonly changes: number;
  /** The folder of the workspace as the client names it, which can be a link */
  readonly folder: string;
}

interface Known {
  readonly file: OpenFile;
  readonly lines: readonly string[];
  readonly result: OpenFileResult;
}

/** Nothing about a project: the server has no worker, or it was not told that it is trusted. */
export const NO_PROJECT: ProjectAnswers = {
  initialize: () => undefined,
  findingsOf: () => [],
  linkOf: () => undefined,
  whoSetAt: () => undefined,
  close: () => undefined,
};

function readOpenFile(
  document: TextDocument,
  folders: readonly string[],
  changes: number
): (OpenFile & { real: string }) | undefined {
  const path = filePathOf(document.uri);
  const place = path && projectPlaceOf(path, folders);
  if (!path || !place) return undefined;
  for (const folder of folders) {
    const real = realPathIn(folder, path);
    if (real) return { document, text: document.getText(), place, changes, folder, real };
  }
  return undefined;
}

/**
 * Resolves the projects of the open files in a worker, after each change. Only in a workspace
 * which the user trusts.
 *
 * @param start - Starts the worker
 * @param publish - Sends the findings of a file again
 */
export function provideProjects(
  connection: Connection,
  documents: TextDocuments<TextDocument>,
  start: () => WorkerLike,
  publish: (uri: string) => void
): ProjectAnswers {
  const host = new WorkerHost<ProjectJob, ProjectResult>(start, LIMIT_MS);
  const known = new Map<string, Known>();
  /** The projects which were stopped. They wait for a saved file */
  const stopped = new Set<string>();
  const told = new Set<string>();
  let timer: NodeJS.Timeout | undefined;
  let changes = 0;
  let hasFolders = false;
  let isTrusted = false;

  const tell = (message: string): void => {
    if (told.has(message)) return;
    told.add(message);
    connection.console.warn(message);
  };

  const forget = (uri: string): void => {
    if (known.delete(uri) && documents.get(uri)) publish(uri);
  };

  const apply = (files: ReadonlyMap<string, OpenFile>, { files: results }: ProjectResult): void => {
    for (const [real, file] of files) {
      const { uri } = file.document;
      const result = results.get(real);
      if (documents.get(uri) !== file.document) continue;
      if (!result) {
        forget(uri);
        continue;
      }
      known.set(uri, { file, lines: splitLines(file.text), result });
      publish(uri);
    }
  };

  const runProject = async (files: ReadonlyMap<string, OpenFile>): Promise<void> => {
    const [first] = files.values();
    if (!first || stopped.has(first.place.root)) return;
    const { place } = first;
    const texts = new Map([...files].map(([real, { text }]) => [real, text]));
    const outcome = await host.run(place.root, { place, texts });
    if (outcome.kind === 'replaced') return;
    if (outcome.kind === 'done') {
      apply(files, outcome.result);
      return;
    }
    for (const { document } of files.values()) forget(document.uri);
    const name = relative(place.workspace, place.root) || '.';
    if (outcome.kind === 'stopped') {
      stopped.add(place.root);
      tell(
        `The project in ${name} was not resolved, because ${REASONS[outcome.reason]}. ` +
          'It is tried again when a file is saved. The checks of each file still work.'
      );
    } else {
      // The message can quote a path or a value of the config
      tell(`The project in ${name} was not resolved. Run "prs validate" to see why.`);
    }
  };

  const run = async (): Promise<void> => {
    const opened = hasFolders ? await connection.workspace.getWorkspaceFolders() : null;
    const folders = (opened ?? []).flatMap(({ uri }) => filePathOf(uri) ?? []);
    const projects = new Map<string, Map<string, OpenFile>>();
    for (const document of documents.all()) {
      const file = readOpenFile(document, folders, changes);
      if (!file) {
        forget(document.uri);
        continue;
      }
      const files = projects.get(file.place.root) ?? new Map<string, OpenFile>();
      projects.set(file.place.root, files.set(file.real, file));
    }
    await Promise.all([...projects.values()].map(runProject));
  };

  const schedule = (): void => {
    changes++;
    clearTimeout(timer);
    if (!isTrusted) return;
    timer = setTimeout(() => {
      run().catch(() => tell('A project was not resolved.'));
    }, DEBOUNCE_MS);
  };

  const tryAgain = (): void => {
    stopped.clear();
    schedule();
  };

  documents.onDidChangeContent(schedule);
  documents.onDidSave(tryAgain);
  documents.onDidClose(({ document }) => {
    known.delete(document.uri);
    schedule();
  });
  connection.onDidChangeWatchedFiles(tryAgain);
  connection.onNotification(TRUSTED_NOTIFICATION, () => {
    isTrusted = true;
    schedule();
  });

  /** The address of a file, below the folder which the client opened. */
  const uriOf = (target: string, { place, folder }: OpenFile): string =>
    pathToFileURL(
      isInside(place.workspace, target) ? join(folder, relative(place.workspace, target)) : target
    ).href;

  return {
    initialize({ capabilities, initializationOptions }) {
      hasFolders = capabilities.workspace?.workspaceFolders === true;
      isTrusted = (initializationOptions as { trusted?: unknown } | undefined)?.trusted === true;
    },
    findingsOf(document) {
      const last = known.get(document.uri);
      if (last?.file.document !== document) return [];
      const lines = splitLines(document.getText());
      // The next result is on its way. Until then a finding stays when its line is the same
      return last.result.findings
        .filter(({ range: { start } }) => lines[start.line] === last.lines[start.line])
        .map((finding) => ({ ...finding, source: 'promptscript' }));
    },
    linkOf(document, raw) {
      const last = known.get(document.uri);
      if (last?.file.document !== document) return undefined;
      const found: ProjectImport | undefined = last.result.imports.find((item) => item.raw === raw);
      if (!found || found.targets.length === 0) return undefined;
      const uris = found.targets.map((target) => uriOf(target, last.file));
      return { uris, isVerified: found.isVerified };
    },
    whoSetAt(document, offset) {
      const last = known.get(document.uri);
      if (last?.file.document !== document || last.file.changes !== changes) return undefined;
      return last.result.whoSet.find(({ start, end }) => start <= offset && offset < end);
    },
    close() {
      clearTimeout(timer);
      host.close();
    },
  };
}
