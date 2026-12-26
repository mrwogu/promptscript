import { useRef, useEffect } from 'react';
import MonacoEditor, { type Monaco, type OnMount } from '@monaco-editor/react';
import type { editor as MonacoEditorApi } from 'monaco-editor';
import { usePlaygroundStore, selectActiveFileContent } from '../store';
import {
  registerPrsLanguage,
  createPrsCompletionProvider,
  PRS_LANGUAGE_ID,
} from '../utils/prs-language';
import { languageForPath } from '../utils/file-language';
import { modelPath } from '../utils/model-path';

export function Editor() {
  const activeFile = usePlaygroundStore((s) => s.activeFile);
  const content = usePlaygroundStore(selectActiveFileContent);
  const updateFile = usePlaygroundStore((s) => s.updateFile);
  const monacoRef = useRef<Monaco | null>(null);
  const editorRef = useRef<MonacoEditorApi.IStandaloneCodeEditor | null>(null);
  const files = usePlaygroundStore((s) => s.files);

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

  const handleEditorWillMount = (monaco: Monaco) => {
    // Register PRS language before editor mounts
    registerPrsLanguage(monaco);

    // Register completion provider
    monaco.languages.registerCompletionItemProvider(
      PRS_LANGUAGE_ID,
      createPrsCompletionProvider(monaco)
    );

    monacoRef.current = monaco;
  };

  const handleEditorDidMount: OnMount = (editor) => {
    editorRef.current = editor;
    // Focus editor when mounted
    editor.focus();
  };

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
