import { create } from 'zustand';
import type { CompileResult, CompileError, CompileWarning } from '@promptscript/browser-compiler';
import type { FormatterOutput } from '@promptscript/formatters';
import type { KnownTarget } from '@promptscript/core';
import { TARGET_DEFINITIONS, isKnownTarget, normalizeOutputCollisionKey } from '@promptscript/core';

/**
 * Target/formatter name.
 * @deprecated Use `KnownTarget` from `@promptscript/core` directly.
 */
export type FormatterName = KnownTarget;

export interface FileState {
  path: string;
  content: string;
}

/**
 * Output convention type.
 */
export type ConventionType = 'markdown' | 'xml';

/**
 * Target-specific configuration.
 */
export interface TargetSettings {
  enabled: boolean;
  version?: string;
  convention?: ConventionType;
  rulesMode?: 'monolith' | 'split';
}

/**
 * Formatting options for output.
 */
export interface FormattingSettings {
  tabWidth: 2 | 4;
  proseWrap: 'always' | 'never' | 'preserve';
  printWidth: number;
}

/**
 * Playground configuration state.
 */
export interface PlaygroundConfig {
  targets: Record<FormatterName, TargetSettings>;
  formatting: FormattingSettings;
  /**
   * Simulated environment variables for interpolation.
   * These are used to replace ${VAR} and ${VAR:-default} syntax in source files.
   */
  envVars: Record<string, string>;
}

/** A file removed in the file tree, kept for undo. */
export interface DeletedFile {
  file: FileState;
  index: number;
  wasEntry: boolean;
  id: number;
}

export interface PlaygroundState {
  // Files
  files: FileState[];
  activeFile: string;
  openTabs: string[];
  /** Entry file of a shared link, null when the compiler picks it */
  entryFile: string | null;
  /** The `prs serve` host which the files came from, null for a project of the browser */
  server: string | null;
  deleted: DeletedFile | null;
  /** A number for each file by path, which stays through renames */
  fileIds: Record<string, number>;
  /** Counts the sets of files which the page has shown. */
  view: number;
  /** Files by id whose text was sent to the server and is not on its disk yet. */
  unsent: Record<number, number>;

  // Compilation
  isCompiling: boolean;
  compileResult: CompileResult | null;
  lastCompileTime: number | null;

  // Configuration
  config: PlaygroundConfig;

  // UI
  activeFormatter: FormatterName;
  showErrors: boolean;
  showExamples: boolean;
  showConfig: boolean;
  showEnvVars: boolean;
  /** null until the user decides, then the tree stays as chosen */
  showFileTree: boolean | null;
  /** Message about something the page could not do, until the user closes it */
  notice: string | null;
  /** What the disk of `prs serve` holds, by path. Null without a server. */
  saved: Record<string, string> | null;
  /** The last failed change of a file on the server, by path. */
  fileErrors: Record<string, string>;
  /** Disk versions which wait for a choice, null when the file is gone there. */
  conflicts: Record<string, string | null>;
  /** The files of the server are not here yet. */
  loading: boolean;

  // File actions
  setActiveFile: (path: string) => void;
  updateFile: (path: string, content: string) => void;
  addFile: (path: string, content: string) => void;
  deleteFile: (path: string) => void;
  removeFile: (path: string) => void;
  restoreFile: (removed?: DeletedFile) => void;
  setSaved: (saved: Record<string, string> | null) => void;
  /** Null content means that the file is not on the disk. */
  markSaved: (path: string, content: string | null) => void;
  setFileError: (path: string, message: string | null) => void;
  fileId: (path: string) => number;
  /** The text of the file is on its way. Returns the number of this send. */
  markUnsent: (id: number) => number;
  /** The send has worked, and so has everything which was asked before it. */
  markSent: (id: number, send: number) => void;
  /** Without `disk` the conflict is over. */
  setConflict: (path: string, disk?: string | null) => void;
  resolveConflict: (path: string, keep: 'mine' | 'disk') => void;
  setLoading: (loading: boolean) => void;
  setEntryFile: (path: string) => void;
  renameFile: (oldPath: string, newPath: string) => void;
  setFiles: (files: FileState[]) => void;
  setServer: (server: string | null) => void;
  openFile: (path: string) => void;
  closeTab: (path: string) => void;

  // Compile actions
  setCompiling: (isCompiling: boolean) => void;
  setCompileResult: (result: CompileResult | null) => void;

  // Config actions
  setTargetEnabled: (target: FormatterName, enabled: boolean) => void;
  setTargetVersion: (target: FormatterName, version: string | undefined) => void;
  setTargetConvention: (target: FormatterName, convention: ConventionType | undefined) => void;
  setFormatting: (formatting: Partial<FormattingSettings>) => void;
  setConfig: (config: PlaygroundConfig) => void;

  // Env vars actions
  setEnvVar: (name: string, value: string) => void;
  deleteEnvVar: (name: string) => void;
  setEnvVars: (vars: Record<string, string>) => void;

  // UI actions
  setActiveFormatter: (formatter: FormatterName) => void;
  setShowErrors: (show: boolean) => void;
  setShowExamples: (show: boolean) => void;
  setShowConfig: (show: boolean) => void;
  setShowEnvVars: (show: boolean) => void;
  setShowFileTree: (show: boolean) => void;
  setNotice: (notice: string | null) => void;
}

export const DEFAULT_FILE = `@meta {
  id: "skills-example"
  syntax: "1.5.0"
}

@identity {
  """
  You are a development assistant with custom skills and commands.
  You help developers write better code through reviews and testing.
  """
}

@context {
  languages: ["TypeScript", "JavaScript"]
  runtime: "Node.js 20+"
  frameworks: ["React", "Vite"]
}

@skills {
  review: {
    description: "Review code for bugs and improvements"
    content: """
    When reviewing code:
    1. Check for potential bugs and edge cases
    2. Suggest performance improvements
    3. Verify error handling is complete
    4. Check for security vulnerabilities
    """
  }
  test: {
    description: "Run tests and analyze coverage"
    content: """
    When running tests:
    1. Execute the test suite with coverage
    2. Report failures clearly with context
    3. Suggest missing test cases
    4. Verify edge cases are covered
    """
  }
  refactor: {
    description: "Refactor code for better maintainability"
    content: """
    When refactoring:
    1. Identify code smells and duplication
    2. Apply SOLID principles
    3. Improve naming and readability
    4. Ensure tests still pass
    """
  }
}

@shortcuts {
  "/review": "Run the review skill on current file"
  "/test": "Run the test skill"
  "/refactor": "Refactor the selected code"
  "/docs": "Generate documentation for current file"
}

@standards {
  @header "Engineering Standards"

  code: {
    languages: ["TypeScript"]
    testing: ["Vitest", "Testing Library"]
  }
  git: {
    format: "Conventional Commits"
    types: ["feat", "fix", "docs", "refactor", "test"]
  }
}

@restrictions {
  - "Always explain your reasoning before making changes"
  - "Ask for clarification when requirements are unclear"
  - "Never skip writing tests for new functionality"
}
`;

/**
 * Build default Playground target settings from the canonical target catalog.
 */
function createDefaultTargets(): Record<KnownTarget, TargetSettings> {
  const targets = {} as Record<KnownTarget, TargetSettings>;
  for (const [name, def] of Object.entries(TARGET_DEFINITIONS) as [
    KnownTarget,
    (typeof TARGET_DEFINITIONS)[KnownTarget],
  ][]) {
    targets[name] = {
      enabled: def.features.defaultEnabled,
      version: def.features.defaultVersion,
    };
  }
  return targets;
}

export const DEFAULT_FORMATTER: KnownTarget = 'github';

export const DEFAULT_CONFIG: PlaygroundConfig = {
  targets: createDefaultTargets(),
  formatting: {
    tabWidth: 2,
    proseWrap: 'preserve',
    printWidth: 80,
  },
  envVars: {},
};

export function withoutKey<T>(record: Record<string, T>, key: string): Record<string, T> {
  return Object.fromEntries(Object.entries(record).filter(([name]) => name !== key));
}

let lastId = 0;
let lastSend = 0;

/** A copy of the record with the value of the key set, or removed when undefined. */
function withEntry<T>(record: Record<string, T>, key: string, value?: T): Record<string, T> {
  const rest = withoutKey(record, key);
  return value === undefined ? rest : { ...rest, [key]: value };
}

export const usePlaygroundStore = create<PlaygroundState>((set, get) => ({
  // Initial state
  files: [{ path: 'project.prs', content: DEFAULT_FILE }],
  activeFile: 'project.prs',
  openTabs: ['project.prs'],
  entryFile: null,
  server: null,
  deleted: null,
  fileIds: { 'project.prs': 0 },
  unsent: {},
  isCompiling: false,
  compileResult: null,
  lastCompileTime: null,
  config: DEFAULT_CONFIG,
  activeFormatter: DEFAULT_FORMATTER,
  showErrors: false,
  showExamples: false,
  showConfig: false,
  showEnvVars: false,
  showFileTree: null,
  notice: null,
  saved: null,
  fileErrors: {},
  conflicts: {},
  view: 0,
  loading: false,

  // File actions
  setActiveFile: (path) => set({ activeFile: path }),

  updateFile: (path, content) =>
    set((state) => ({
      files: state.files.map((f) => (f.path === path ? { ...f, content } : f)),
    })),

  addFile: (path, content) =>
    set((state) => {
      // The server reports files which a rename or an undo here has just created
      if (state.files.some((f) => f.path === path)) {
        return { files: state.files.map((f) => (f.path === path ? { ...f, content } : f)) };
      }
      return {
        files: [...state.files, { path, content }],
        openTabs: [...state.openTabs, path],
        activeFile: path,
        fileIds: { ...state.fileIds, [path]: ++lastId },
      };
    }),

  deleteFile: (path) =>
    set((state) => {
      const newFiles = state.files.filter((f) => f.path !== path);
      const newTabs = state.openTabs.filter((t) => t !== path);
      const newActiveFile =
        state.activeFile === path
          ? (newTabs[newTabs.length - 1] ?? newFiles[0]?.path ?? 'project.prs')
          : state.activeFile;
      return {
        files: newFiles,
        openTabs: newTabs,
        activeFile: newActiveFile,
        entryFile: state.entryFile === path ? null : state.entryFile,
        fileIds: withoutKey(state.fileIds, path),
      };
    }),

  removeFile: (path) => {
    const { files, entryFile, deleteFile, fileId } = get();
    const index = files.findIndex((f) => f.path === path);
    if (index === -1 || files.length === 1) return;
    set({
      deleted: { file: files[index]!, index, wasEntry: entryFile === path, id: fileId(path) },
    });
    deleteFile(path);
  },

  restoreFile: (removed) =>
    set((state) => {
      const deleted = removed ?? state.deleted;
      // Undo of a newer deletion stays possible
      const rest = deleted === state.deleted ? null : state.deleted;
      if (!deleted || state.files.some((f) => f.path === deleted.file.path)) {
        return { deleted: rest };
      }
      const files = [...state.files];
      files.splice(deleted.index, 0, deleted.file);
      return {
        files,
        openTabs: [...state.openTabs, deleted.file.path],
        activeFile: deleted.file.path,
        entryFile: deleted.wasEntry ? deleted.file.path : state.entryFile,
        fileIds: { ...state.fileIds, [deleted.file.path]: deleted.id },
        deleted: rest,
      };
    }),

  setSaved: (saved) =>
    set((state) => {
      if (saved) return { saved };
      // What the disk has does not count as sent and lost after Disconnect
      const isSaved = (id: string): boolean =>
        state.files.some(
          ({ path, content }) =>
            String(state.fileIds[path]) === id && state.saved?.[path] === content
        );
      const unsent = Object.entries(state.unsent).filter(([id]) => !isSaved(id));
      return { saved, fileErrors: {}, conflicts: {}, unsent: Object.fromEntries(unsent) };
    }),

  setConflict: (path, disk) =>
    set((state) => ({ conflicts: withEntry(state.conflicts, path, disk) })),

  setLoading: (loading) => set({ loading }),

  resolveConflict: (path, keep) => {
    const { conflicts, updateFile, markSaved, setConflict, setFileError } = get();
    if (!Object.hasOwn(conflicts, path)) return;
    const disk = conflicts[path] ?? null;
    if (keep === 'disk' && disk !== null) updateFile(path, disk);
    // The disk version is known now, so the next save may replace it
    markSaved(path, disk);
    setConflict(path);
    setFileError(path, null);
  },

  markSaved: (path, content) =>
    set((state) =>
      state.saved ? { saved: withEntry(state.saved, path, content ?? undefined) } : {}
    ),

  setFileError: (path, message) =>
    set((state) => ({ fileErrors: withEntry(state.fileErrors, path, message ?? undefined) })),

  fileId: (path) => {
    const known = get().fileIds[path];
    if (known !== undefined) return known;
    const id = ++lastId;
    set((state) => ({ fileIds: { ...state.fileIds, [path]: id } }));
    return id;
  },

  markUnsent: (id) => {
    const send = ++lastSend;
    set((state) => ({ unsent: { ...state.unsent, [id]: send } }));
    return send;
  },

  markSent: (id, send) =>
    set((state) => {
      const last = state.unsent[id];
      return last === undefined || last > send
        ? {}
        : { unsent: withoutKey(state.unsent, String(id)) };
    }),

  setEntryFile: (path) =>
    set((state) => ({
      entryFile: path,
      openTabs: state.openTabs.includes(path) ? state.openTabs : [...state.openTabs, path],
      activeFile: path,
    })),

  renameFile: (oldPath, newPath) => {
    const id = get().fileId(oldPath);
    set((state) => ({
      files: state.files.map((f) => (f.path === oldPath ? { ...f, path: newPath } : f)),
      openTabs: state.openTabs.map((t) => (t === oldPath ? newPath : t)),
      activeFile: state.activeFile === oldPath ? newPath : state.activeFile,
      entryFile: state.entryFile === oldPath ? newPath : state.entryFile,
      fileIds: { ...withoutKey(state.fileIds, oldPath), [newPath]: id },
    }));
  },

  setFiles: (files) =>
    set((state) => ({
      view: state.view + 1,
      files,
      openTabs: files.map((f) => f.path),
      activeFile: files[0]?.path ?? 'project.prs',
      entryFile: null,
      server: null,
      deleted: null,
      fileIds: Object.fromEntries(files.map((f) => [f.path, ++lastId])),
      unsent: {},
    })),

  setServer: (server) => set({ server }),

  openFile: (path) =>
    set((state) => ({
      openTabs: state.openTabs.includes(path) ? state.openTabs : [...state.openTabs, path],
      activeFile: path,
    })),

  closeTab: (path) =>
    set((state) => {
      const newTabs = state.openTabs.filter((t) => t !== path);
      const newActiveFile =
        state.activeFile === path
          ? (newTabs[newTabs.length - 1] ?? state.files[0]?.path ?? 'project.prs')
          : state.activeFile;
      return { openTabs: newTabs, activeFile: newActiveFile };
    }),

  // Compile actions
  setCompiling: (isCompiling) => set({ isCompiling }),

  setCompileResult: (result) =>
    set({
      compileResult: result,
      lastCompileTime: Date.now(),
      showErrors: result !== null && !result.success,
    }),

  // Config actions
  setTargetEnabled: (target, enabled) =>
    set((state) => ({
      config: {
        ...state.config,
        targets: {
          ...state.config.targets,
          [target]: { ...state.config.targets[target], enabled },
        },
      },
    })),

  setTargetVersion: (target, version) =>
    set((state) => ({
      config: {
        ...state.config,
        targets: {
          ...state.config.targets,
          [target]: { ...state.config.targets[target], version },
        },
      },
    })),

  setTargetConvention: (target, convention) =>
    set((state) => ({
      config: {
        ...state.config,
        targets: {
          ...state.config.targets,
          [target]: { ...state.config.targets[target], convention },
        },
      },
    })),

  setFormatting: (formatting) =>
    set((state) => ({
      config: {
        ...state.config,
        formatting: { ...state.config.formatting, ...formatting },
      },
    })),

  setConfig: (config) => set({ config }),

  // Env vars actions
  setEnvVar: (name, value) =>
    set((state) => ({
      config: {
        ...state.config,
        envVars: { ...state.config.envVars, [name]: value },
      },
    })),

  deleteEnvVar: (name) =>
    set((state) => {
      const { [name]: _deleted, ...rest } = state.config.envVars;
      void _deleted; // Intentionally unused - destructuring to remove key
      return {
        config: {
          ...state.config,
          envVars: rest,
        },
      };
    }),

  setEnvVars: (vars) =>
    set((state) => ({
      config: {
        ...state.config,
        envVars: vars,
      },
    })),

  // UI actions
  setActiveFormatter: (formatter) => set({ activeFormatter: formatter }),
  setShowErrors: (show) => set({ showErrors: show }),
  setShowExamples: (show) => set({ showExamples: show }),
  setShowConfig: (show) => set({ showConfig: show }),
  setShowEnvVars: (show) => set({ showEnvVars: show }),
  setShowFileTree: (show) => set({ showFileTree: show }),
  setNotice: (notice) => set({ notice }),
}));

// Selectors
export const selectActiveFileContent = (state: PlaygroundState) =>
  state.files.find((f) => f.path === state.activeFile)?.content ?? '';

/** Without a choice of the user the tree shows when there is more than one file. */
export const selectShowFileTree = (state: PlaygroundState): boolean =>
  state.showFileTree ?? state.files.length > 1;

/** Whether the file has text which is not on the disk of the server. */
export const selectIsUnsaved =
  (path: string) =>
  (state: PlaygroundState): boolean =>
    state.files.some(
      (f) =>
        f.path === path &&
        // After Disconnect only what was sent and did not arrive counts
        (state.saved === null
          ? Object.hasOwn(state.unsent, state.fileIds[path] ?? -1)
          : f.content !== state.saved[path])
    );

/**
 * Whether the text may be nowhere else than on the page. Besides unsaved text this is one which
 * a waiting save can replace on the disk, and an older one while the user has to choose.
 */
export const selectIsOnlyHere =
  (path: string) =>
  (state: PlaygroundState): boolean =>
    selectIsUnsaved(path)(state) ||
    Object.hasOwn(state.conflicts, path) ||
    Object.hasOwn(state.unsent, state.fileIds[path] ?? -1);

export const selectFilesAsMap = (state: PlaygroundState) => {
  const map: Record<string, string> = {};
  for (const file of state.files) {
    map[file.path] = file.content;
  }
  return map;
};

/**
 * Get all output files for a formatter.
 * Each formatter can produce multiple files (main + additional).
 * Which file belongs to which formatter comes from the compile result only.
 */
export const selectOutputsForFormatter = (
  state: Pick<PlaygroundState, 'compileResult'>,
  formatter: FormatterName
): FormatterOutput[] => {
  if (!state.compileResult?.outputs) return [];

  const owners = state.compileResult.outputOwners;
  const plan = state.compileResult.outputPlan;
  // When two targets emit the very same file (AGENTS.md, CLAUDE.md), the plan
  // keeps the first owner only. The other target still emitted it, so its tab
  // has to show it too.
  // Collisions come in compile order. A later file with different content wins
  // the path, so everybody who shared the earlier content no longer has it.
  // The planner compares paths case-insensitively, so the keys do the same.
  const sharers = new Map<string, Set<string>>();
  for (const collision of plan?.collisions ?? []) {
    const key = normalizeOutputCollisionKey(collision.path);
    if (collision.identical) {
      const sharing = sharers.get(key) ?? new Set<string>();
      sharing.add(collision.incomingOwner);
      sharers.set(key, sharing);
    } else if (collision.resolution === 'replace-existing') {
      sharers.delete(key);
    }
  }
  const isShared = (path: string): boolean =>
    sharers.get(normalizeOutputCollisionKey(path))?.has(formatter) ?? false;

  const results: FormatterOutput[] = [];
  for (const [path, output] of state.compileResult.outputs) {
    const owner = owners?.get(path);
    if (owner === undefined) continue;
    if (owner === formatter || isShared(path)) results.push(output);
  }

  // Sort: main file first, then alphabetically. A primary file shared with an
  // earlier target is known from the collision only.
  const plannedMain = new Set([
    ...(plan?.files ?? [])
      .filter((file) => file.role === 'primary' && file.owner === formatter)
      .map((file) => normalizeOutputCollisionKey(file.path)),
    ...(plan?.collisions ?? [])
      .filter(
        (collision) =>
          collision.identical &&
          collision.incomingRole === 'primary' &&
          collision.incomingOwner === formatter &&
          isShared(collision.path)
      )
      .map((collision) => normalizeOutputCollisionKey(collision.path)),
  ]);
  const isMain = (path: string): boolean =>
    plannedMain.size > 0
      ? plannedMain.has(normalizeOutputCollisionKey(path))
      : path === TARGET_DEFINITIONS[formatter].outputPath;
  results.sort((a, b) => {
    const aIsMain = isMain(a.path);
    const bIsMain = isMain(b.path);
    if (aIsMain && !bIsMain) return -1;
    if (!aIsMain && bIsMain) return 1;
    return a.path.localeCompare(b.path);
  });

  return results;
};

/** A file the formatter emitted that is not in its output, because another target owns it. */
export interface ReplacedOutput {
  path: string;
  owner: KnownTarget;
}

/**
 * Find the files a formatter emitted that are missing from its output because
 * another target owns the path. A file whose text is in the main file of the
 * formatter too is not listed. Returns new objects on every call, so do not
 * pass it to a `useShallow` store selector.
 */
export function findReplacedOutputs(
  state: Pick<PlaygroundState, 'compileResult'>,
  formatter: KnownTarget
): ReplacedOutput[] {
  const owners = state.compileResult?.outputOwners;
  if (!owners) return [];

  const emitted = new Set(
    (state.compileResult?.outputPlan?.collisions ?? [])
      .filter(
        (collision) =>
          !collision.lossless &&
          (collision.existingOwner === formatter || collision.incomingOwner === formatter)
      )
      .map((collision) => normalizeOutputCollisionKey(collision.path))
  );
  for (const output of selectOutputsForFormatter(state, formatter)) {
    emitted.delete(normalizeOutputCollisionKey(output.path));
  }

  const replaced: ReplacedOutput[] = [];
  for (const [path, owner] of owners) {
    if (!emitted.has(normalizeOutputCollisionKey(path))) continue;
    if (owner !== formatter && isKnownTarget(owner)) replaced.push({ path, owner });
  }
  replaced.sort((a, b) => a.path.localeCompare(b.path));
  return replaced;
}

/**
 * Get single output for a formatter (legacy selector for compatibility).
 */
export const selectOutputForFormatter = (
  state: PlaygroundState,
  formatter: FormatterName
): FormatterOutput | undefined => {
  const outputs = selectOutputsForFormatter(state, formatter);
  return outputs[0];
};

export const selectErrors = (state: PlaygroundState): CompileError[] =>
  state.compileResult?.errors ?? [];

export const selectHasErrors = (state: PlaygroundState): boolean =>
  (state.compileResult?.errors?.length ?? 0) > 0;

export const selectWarnings = (state: PlaygroundState): CompileWarning[] =>
  state.compileResult?.warnings ?? [];

export const selectHasWarnings = (state: PlaygroundState): boolean =>
  (state.compileResult?.warnings?.length ?? 0) > 0;

export const selectEnabledTargets = (state: PlaygroundState): FormatterName[] =>
  (Object.entries(state.config.targets) as [FormatterName, TargetSettings][])
    .filter(([, settings]) => settings.enabled)
    .map(([name]) => name);
