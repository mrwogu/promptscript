import { join, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import type {
  Connection,
  Diagnostic,
  InitializeParams,
  TextDocuments,
} from 'vscode-languageserver';
import type { TextDocument } from 'vscode-languageserver-textdocument';
import { canMatter } from './file-changes.js';
import { filePathOf } from './local-import.js';
import type { MachineConfig } from './machine-config.js';
import type { OpenFileResult, ProjectImport } from './open-file-result.js';
import {
  isInside,
  projectPlaceOf,
  realPathIn,
  workspaceOf,
  type ProjectPlace,
} from './project-place.js';
import { splitLines } from './range.js';
import type { WhoSet } from './who-set.js';
import type { ProjectJob, ProjectResult } from './resolve-project.js';
import { isInCopy, isVendored } from './repository-copy.js';
import { StoppedProjects } from './stopped-projects.js';
import { WorkerHost, type Outcome, type StopReason, type WorkerLike } from './worker-host.js';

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

/** How the server resolves projects. The times are only for specs. */
export interface ProjectOptions {
  /** Starts the worker */
  readonly start: () => WorkerLike;
  /** The cache folder of `prs` */
  readonly cacheDir: string;
  /** Asked for each run, since a config can be added */
  readonly machine: () => MachineConfig;
  readonly debounceMs?: number;
  /** The wait after a project was stopped for the first time */
  readonly pauseMs?: number;
}

/** Where an import leads, for the client. */
export interface ImportLink {
  readonly uris: readonly string[];
  readonly isVerified: boolean;
}

/** What the project tells about open files. Everything is of the newest result. */
export interface ProjectAnswers {
  initialize(params: InitializeParams): void;
  initialized(): void;
  findingsOf(document: TextDocument): Diagnostic[];
  linkOf(document: TextDocument, raw: string): ImportLink | undefined;
  /** Only when no file changed since the result, since each change can move the places. */
  whoSetAt(document: TextDocument, offset: number): WhoSet | undefined;
  /** Whether a file is in a copy of a repository. It needs no trust and no result. */
  isInCopy(path: string): boolean;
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
  readonly real: string;
}

interface Known {
  readonly file: OpenFile;
  readonly lines: readonly string[];
  readonly result: OpenFileResult;
}

/** The open files of a project. */
interface OpenProject {
  readonly place: ProjectPlace;
  /** The folder of the project as the client names it */
  readonly folder: string;
  readonly files: OpenFile[];
}

/** Nothing about a project: the server has no worker, or it was not told that it is trusted. */
export const NO_PROJECT: ProjectAnswers = {
  initialize: () => undefined,
  initialized: () => undefined,
  findingsOf: () => [],
  linkOf: () => undefined,
  whoSetAt: () => undefined,
  isInCopy: isVendored,
  close: () => undefined,
};

function readOpenFile(
  document: TextDocument,
  folders: readonly string[],
  changes: number
): OpenFile | undefined {
  const path = filePathOf(document.uri);
  const folder = path && workspaceOf(path, folders);
  if (!path || !folder) return undefined;
  try {
    const place = projectPlaceOf(path, folders);
    const real = realPathIn(folder, path);
    return place && real
      ? { document, text: document.getText(), place, changes, folder, real }
      : undefined;
  } catch {
    // A folder which nobody may read stops only this file
    return undefined;
  }
}

/** The path of a file below the folder which the client opened. */
function openedPath(target: string, { place, folder }: Pick<OpenFile, 'place' | 'folder'>): string {
  return isInside(place.workspace, target)
    ? join(folder, relative(place.workspace, target))
    : target;
}

/** What the output says about a project without a result. */
function messageOf(
  { place }: OpenProject,
  outcome: Extract<Outcome<unknown>, { kind: 'failed' | 'stopped' }>
): string {
  const start = `The project in ${relative(place.workspace, place.root) || '.'} was not resolved`;
  if (outcome.kind === 'stopped') {
    return (
      `${start}, because ${REASONS[outcome.reason]}. It is tried again after a pause, when a ` +
      'file of it is saved. The checks of each file still work.'
    );
  }
  // The error can quote a path or a value of the config
  return `${start}. The editor can not read its configuration, its lockfile or one of its files.`;
}

/**
 * Resolves the projects of the open files in a worker, after each change. Only in a workspace
 * which the user trusts.
 *
 * @param options - How to start the worker, and what it gets from the computer
 * @param publish - Sends the findings of a file again
 */
export function provideProjects(
  connection: Connection,
  documents: TextDocuments<TextDocument>,
  { start, cacheDir, machine, debounceMs = DEBOUNCE_MS, pauseMs }: ProjectOptions,
  publish: (uri: string) => void
): ProjectAnswers {
  const host = new WorkerHost<ProjectJob, ProjectResult>(start, LIMIT_MS);
  const known = new Map<string, Known>();
  const stopped = new StoppedProjects(pauseMs);
  /** The files of the last result of each project, as the client names them */
  const sources = new Map<string, ReadonlySet<string>>();
  /** The folder of each project with an open file, as the client names it */
  const openedRoots = new Map<string, string>();
  /** The last message of each project, until it works again */
  const told = new Map<string, string>();
  let timer: NodeJS.Timeout | undefined;
  let changes = 0;
  let pause: NodeJS.Timeout | undefined;
  let hasFolders = false;
  let isTrusted = false;

  const tell = (root: string, message: string): void => {
    if (told.get(root) === message) return;
    told.set(root, message);
    connection.console.warn(message);
  };

  const forget = (uri: string): void => {
    if (known.delete(uri) && documents.get(uri)) publish(uri);
  };

  const apply = ({ place, files }: OpenProject, result: ProjectResult): void => {
    const { root } = place;
    stopped.delete(root);
    told.delete(root);
    const [first] = files;
    sources.set(root, new Set(result.sources.map((source) => openedPath(source, first!))));
    for (const file of files) {
      const { uri } = file.document;
      const found = result.files.get(file.real);
      if (documents.get(uri) !== file.document) continue;
      if (!found) {
        forget(uri);
        continue;
      }
      known.set(uri, { file, lines: splitLines(file.text), result: found });
      publish(uri);
    }
  };

  const runProject = async (project: OpenProject): Promise<void> => {
    const { place, files } = project;
    if (stopped.waitOf(place.root) > 0) return;
    const texts = new Map(files.map(({ real, text }) => [real, text]));
    const outcome = await host.run(place.root, { place, texts, machine: machine() });
    if (outcome.kind === 'replaced') return;
    if (outcome.kind === 'stopped') {
      const { hadNewer } = outcome;
      stopped.add(place.root, hadNewer);
      // Starts the pause
      if (hadNewer) schedule();
    }
    // Its config or its folder of the workspace can be gone in the meantime
    if (!openedRoots.has(place.root)) return;
    if (outcome.kind === 'done') {
      apply(project, outcome.result);
      return;
    }
    for (const { document } of files) forget(document.uri);
    tell(place.root, messageOf(project, outcome));
  };

  const openProjects = (folders: readonly string[]): OpenProject[] => {
    const projects = new Map<string, OpenProject>();
    for (const document of documents.all()) {
      const file = readOpenFile(document, folders, changes);
      if (!file) {
        forget(document.uri);
        continue;
      }
      const { place } = file;
      const folder = openedPath(place.root, file);
      const project = projects.get(place.root) ?? { place, folder, files: [] };
      project.files.push(file);
      projects.set(place.root, project);
    }
    return [...projects.values()];
  };

  const run = async (): Promise<void> => {
    const opened = hasFolders ? await connection.workspace.getWorkspaceFolders() : null;
    const projects = openProjects((opened ?? []).flatMap(({ uri }) => filePathOf(uri) ?? []));
    openedRoots.clear();
    for (const { place, folder } of projects) openedRoots.set(place.root, folder);
    clearTimeout(pause);
    const waits = projects.map(({ place }) => stopped.waitOf(place.root));
    const next = Math.min(...waits.filter((wait) => wait > 0));
    if (next < Infinity) pause = setTimeout(schedule, next);
    await Promise.all(projects.map(runProject));
  };

  function schedule(): void {
    changes++;
    clearTimeout(timer);
    if (!isTrusted) return;
    timer = setTimeout(() => {
      run().catch(() => tell('', 'The projects of the open files were not resolved.'));
    }, debounceMs);
  }

  const isFileOf = (path: string, root: string): boolean => {
    const folder = openedRoots.get(root);
    // The last result does not name a file which was new when the project was stopped
    const isBelow = folder !== undefined && isInside(folder, path);
    return isBelow || sources.get(root)?.has(path) === true;
  };

  const hasUsedFiles = (folder: string): boolean =>
    [...sources.values()].some((files) =>
      [...files].some((file) => file.startsWith(`${folder}${sep}`))
    );

  const filesChanged = (paths: readonly string[]): void => {
    if (paths.length === 0) return;
    stopped.want((root) => paths.some((path) => isFileOf(path, root)));
    schedule();
  };

  documents.onDidChangeContent(schedule);
  documents.onDidSave(({ document: { uri } }) => {
    const path = filePathOf(uri);
    if (path) filesChanged([path]);
  });
  documents.onDidClose(({ document }) => {
    known.delete(document.uri);
    schedule();
  });
  connection.onDidChangeWatchedFiles(({ changes }) => {
    filesChanged(
      changes.flatMap(({ uri, type }) => {
        const path = filePathOf(uri);
        return path && canMatter(path, type, hasUsedFiles) ? [path] : [];
      })
    );
  });
  connection.onNotification(TRUSTED_NOTIFICATION, () => {
    isTrusted = true;
    schedule();
  });

  return {
    initialize({ capabilities, initializationOptions }) {
      hasFolders = capabilities.workspace?.workspaceFolders === true;
      isTrusted = (initializationOptions as { trusted?: unknown } | undefined)?.trusted === true;
    },
    initialized() {
      if (hasFolders) connection.workspace.onDidChangeWorkspaceFolders(schedule);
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
      const uris = found.targets.map((target) => pathToFileURL(openedPath(target, last.file)).href);
      return { uris, isVerified: found.isVerified };
    },
    whoSetAt(document, offset) {
      const last = known.get(document.uri);
      if (last?.file.document !== document || last.file.changes !== changes) return undefined;
      return last.result.whoSet.find(({ start, end }) => start <= offset && offset < end);
    },
    isInCopy: (path) => isInCopy(path, cacheDir),
    close() {
      clearTimeout(timer);
      clearTimeout(pause);
      host.close();
    },
  };
}
