import { useRef, useEffect } from 'react';
import MonacoEditor, { type Monaco, type OnMount } from '@monaco-editor/react';
import type { editor as MonacoEditorApi } from 'monaco-editor';
import { usePlaygroundStore, selectActiveFileContent } from '../store';
import {
  registerPrsLanguage,
  createPrsCompletionProvider,
  PRS_LANGUAGE_ID,
} from '../utils/prs-language';
import { setFocusTarget } from '../utils/editor-focus';
import { languageForPath } from '../utils/file-language';
import { modelPath } from '../utils/model-path';

export function Editor() {
  const activeFile = usePlaygroundStore((s) => s.activeFile);
  const content = usePlaygroundStore(selectActiveFileContent);
  const updateFile = usePlaygroundStore((s) => s.updateFile);
  const monacoRef = useRef<Monaco | null>(null);
  const completionRef = useRef<{ dispose: () => void } | null>(null);
  const editorRef = useRef<MonacoEditorApi.IStandaloneCodeEditor | null>(null);
  const files = usePlaygroundStore((s) => s.files);
  const loading = usePlaygroundStore((s) => s.loading);

  // Every file has its own model and undo history. Drop the models of files which are
  // gone, and of hidden files which changed elsewhere, so that no old text comes back.
  useEffect(() => {
    const monaco = monacoRef.current;
    if (!monaco || !editorRef.current) return;

    const contents = new Map(
      files.map((f) => [monaco.Uri.parse(modelPath(f.path)).toString(), f.content] as const)
    );
    const shown = editorRef.current.getModel();
    for (const model of monaco.editor.getModels()) {
      const content = contents.get(model.uri.toString());
      if (content === undefined || (model !== shown && model.getValue() !== content)) {
        model.dispose();
      }
    }
  }, [files]);

  // A change from outside, for example a load from disk, is an undo step of its own.
  // The store tells before the editor gets the new text.
  useEffect(
    () =>
      usePlaygroundStore.subscribe((state) => {
        const editor = editorRef.current;
        const content = state.files.find((f) => f.path === state.activeFile)?.content;
        if (editor && content !== editor.getModel()?.getValue()) editor.pushUndoStop();
      }),
    []
  );

  // Monaco keeps a provider longer than the component which registered it
  useEffect(() => () => completionRef.current?.dispose(), []);

  const handleEditorWillMount = (monaco: Monaco) => {
    // The editor mounts again after a message took its place, Monaco keeps what was set up
    if (monacoRef.current) return;

    // Register PRS language before editor mounts
    registerPrsLanguage(monaco);

    // Register completion provider
    completionRef.current = monaco.languages.registerCompletionItemProvider(
      PRS_LANGUAGE_ID,
      createPrsCompletionProvider(monaco)
    );

    monacoRef.current = monaco;
  };

  const handleEditorDidMount: OnMount = (editor) => {
    editorRef.current = editor;
    setFocusTarget(editor);
    // Focus editor when mounted, but never take it from where the user is
    if (document.activeElement === document.body) editor.focus();
  };

  // Without an editor no key can change a file which the user does not see
  const gone = !files.some((f) => f.path === activeFile);
  if (loading || gone) {
    let message = 'Loading the project...';
    if (!loading) {
      message = files.length > 0 ? `${activeFile} was deleted on the disk.` : 'No file to show.';
    }
    return <output className="block p-4 text-sm text-gray-400">{message}</output>;
  }

  return (
    <div className="h-full">
      <MonacoEditor
        height="100%"
        path={modelPath(activeFile)}
        language={languageForPath(activeFile)}
        theme="prs-dark"
        value={content}
        onChange={(value) => {
          if (value !== undefined) {
            updateFile(activeFile, value);
          }
        }}
        beforeMount={handleEditorWillMount}
        onMount={handleEditorDidMount}
        options={{
          fontSize: 14,
          fontFamily: "'JetBrains Mono', 'Fira Code', Consolas, monospace",
          minimap: { enabled: false },
          scrollBeyondLastLine: false,
          lineNumbers: 'on',
          renderLineHighlight: 'line',
          tabSize: 2,
          wordWrap: 'on',
          automaticLayout: true,
          padding: { top: 12 },
          suggestOnTriggerCharacters: true,
          // Words of the file are no help in a .prs file
          wordBasedSuggestions:
            languageForPath(activeFile) === PRS_LANGUAGE_ID ? 'off' : 'matchingDocuments',
          quickSuggestions: {
            other: true,
            strings: false,
            comments: false,
          },
        }}
      />
    </div>
  );
}
