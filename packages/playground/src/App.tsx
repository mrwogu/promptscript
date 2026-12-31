import { useState, useEffect, useCallback, useRef } from 'react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Header } from './components/Header';
import { ConnectionBar } from './components/ConnectionBar';
import { NoticeBar } from './components/NoticeBar';
import { FileErrorBar } from './components/FileErrorBar';
import { DiskConflictBar } from './components/DiskConflictBar';
import { KeptTextBar } from './components/KeptTextBar';
import { FileTabs } from './components/FileTabs';
import { FileTree } from './components/FileTree';
import { Editor } from './components/Editor';
import { OutputPanel } from './components/OutputPanel';
import { ExampleGallery } from './components/ExampleGallery';
import { KeptProjectBar } from './components/KeptProjectBar';
import { ConfigPanel } from './components/ConfigPanel';
import { EnvVarsPanel } from './components/EnvVarsPanel';
import { useCompiler } from './hooks/useCompiler';
import { useUrlState } from './hooks/useUrlState';
import { useLeaveWarning } from './hooks/useLeaveWarning';
import {
  approveUnkept,
  clearApprovedUnkept,
  editedAfterDisconnect,
  UNKEPT_QUESTION,
} from './utils/after-disconnect';
import { useServerConnection } from './hooks/useServerConnection';
import { useLocalFiles } from './hooks/useLocalFiles';
import { usePlaygroundStore, selectShowFileTree } from './store';
import { hasFlag, setFlag } from './utils/flags';
import { mayConnect, setLeaveLost } from './utils/foreign-files';
import { allowServer, mayFollowLink } from './utils/server-address';
import { canKeepUnsaved, keepUnsaved } from './utils/unsaved-copy';

function PlaygroundLayout() {
  // Initialize compiler hook
  const { compile: doCompile } = useCompiler();
  const {
    handleShare,
    serverParam,
    clearServerParam,
    openWithoutServer,
    openExample,
    switchProject,
  } = useUrlState();
  useLeaveWarning();

  const { status, serverHost, error, connect, disconnect, onFileEvent } = useServerConnection();
  const { saveFile, provider } = useLocalFiles(serverHost, onFileEvent, disconnect);

  const activeServer = usePlaygroundStore((s) => s.server);
  const hasSaved = usePlaygroundStore((s) => s.saved !== null);
  const showExamples = usePlaygroundStore((s) => s.showExamples);
  const setShowExamples = usePlaygroundStore((s) => s.setShowExamples);
  const showFileTree = usePlaygroundStore(selectShowFileTree);

  const [leftWidth, setLeftWidth] = useState(50);
  const [isDragging, setIsDragging] = useState(false);
  const [showMobileBanner, setShowMobileBanner] = useState(false);

  // Onboarding: show examples on first visit
  useEffect(() => {
    const visited = hasFlag('localStorage', 'prs-playground-visited');
    const hasUrlState = window.location.search.length > 0 || window.location.hash.length > 1;
    if (!visited && !hasUrlState) {
      setShowExamples(true);
      setFlag('localStorage', 'prs-playground-visited');
    }
  }, [setShowExamples]);

  // Mobile detection
  useEffect(() => {
    const check = () => {
      if (window.innerWidth < 768) {
        const dismissed = hasFlag('sessionStorage', 'prs-mobile-dismissed');
        if (!dismissed) setShowMobileBanner(true);
      } else {
        setShowMobileBanner(false);
      }
    };
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  // Auto-connect from URL param (only on initial load, not after disconnection)
  const autoConnectAttemptedRef = useRef(false);
  useEffect(() => {
    if (serverParam && status === 'disconnected' && !autoConnectAttemptedRef.current) {
      autoConnectAttemptedRef.current = true;
      if (mayFollowLink(serverParam)) void connect(serverParam);
      else openWithoutServer();
    }
  }, [serverParam, status, connect, openWithoutServer]);

  // Sync server host into URL once the server's files are shown
  useEffect(() => {
    if (serverHost && status === 'connected') {
      allowServer(serverHost);
      if (hasSaved || activeServer === serverHost) {
        const url = new URL(window.location.href);
        url.searchParams.set('server', serverHost);
        window.history.replaceState(null, '', url.toString());
      }
    }
  }, [serverHost, status, hasSaved, activeServer]);

  const handleConnect = useCallback(
    (host: string) => {
      // The files of the server take the place of what only the page has
      if (editedAfterDisconnect()) {
        if (!window.confirm(UNKEPT_QUESTION)) return;
        approveUnkept();
      } else {
        clearApprovedUnkept();
      }
      if (mayConnect(host)) void connect(host);
    },
    [connect]
  );

  // Unsaved text is lost with the page when the browser cannot keep it
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!canKeepUnsaved()) e.preventDefault();
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, []);

  const leaveServer = useCallback(() => {
    disconnect();
    // Before the disk versions are forgotten
    keepUnsaved();
    const { saved, server, setServer, setSaved } = usePlaygroundStore.getState();
    // A link which was opened while connected may hold files of the server again
    if (saved !== null && server === null) setServer(serverHost);
    setSaved(null);
    clearServerParam();
    const url = new URL(window.location.href);
    url.searchParams.delete('server');
    window.history.replaceState(null, '', url.toString());
  }, [disconnect, clearServerParam, serverHost]);

  const handleDisconnect = useCallback(() => {
    const { saved, server } = usePlaygroundStore.getState();
    if (!serverParam || saved !== null || server !== null) return leaveServer();
    // The page never showed the server, so your project must not be written over now.
    // With typed text the address stays, and so nothing is stored
    disconnect();
    if (!editedAfterDisconnect()) openWithoutServer();
  }, [serverParam, leaveServer, disconnect, openWithoutServer]);

  // Other files may replace those of a lost server, which then has to go from the address
  useEffect(() => {
    setLeaveLost(status === 'disconnected' ? leaveServer : null);
    return () => setLeaveLost(null);
  }, [status, leaveServer]);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      // Shift and Caps Lock turn the key into "S"
      if (!mod || e.key.toLowerCase() !== 's') return;
      e.preventDefault();
      if (e.shiftKey) {
        handleShare();
        return;
      }
      doCompile();
      // Does nothing without a server, and reports its own failures
      const state = usePlaygroundStore.getState();
      const content = state.files.find((f) => f.path === state.activeFile)?.content;
      if (content !== undefined) void saveFile(state.activeFile, content);
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [doCompile, handleShare, saveFile]);

  // Resizable panel drag handling
  const handleMouseDown = useCallback(() => {
    setIsDragging(true);
  }, []);

  useEffect(() => {
    if (!isDragging) return;

    const handleMouseMove = (e: MouseEvent) => {
      const pct = (e.clientX / window.innerWidth) * 100;
      setLeftWidth(Math.min(80, Math.max(20, pct)));
    };

    const handleMouseUp = () => {
      setIsDragging(false);
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDragging]);

  const dismissMobile = () => {
    setShowMobileBanner(false);
    setFlag('sessionStorage', 'prs-mobile-dismissed');
  };

  return (
    <div className="h-screen flex flex-col bg-ps-bg">
      <Header />
      <ConnectionBar
        status={status}
        serverHost={serverHost}
        error={error}
        onConnect={handleConnect}
        onDisconnect={handleDisconnect}
      />
      <NoticeBar />
      <FileErrorBar />
      <DiskConflictBar />
      <KeptTextBar />
      <KeptProjectBar onSwitch={switchProject} />

      {/* Mobile overlay */}
      {showMobileBanner && (
        <div className="fixed inset-0 z-40 bg-black/70 flex items-center justify-center p-4">
          <div className="bg-ps-surface rounded-lg p-6 max-w-sm text-center">
            <h2 className="text-lg font-semibold text-white mb-2">Desktop Recommended</h2>
            <p className="text-gray-400 text-sm mb-4">
              The playground works best on larger screens with a keyboard.
            </p>
            <button
              onClick={dismissMobile}
              className="px-4 py-2 text-sm bg-indigo-600 hover:bg-indigo-500 text-white rounded"
            >
              Continue Anyway
            </button>
          </div>
        </div>
      )}

      <main className="flex-1 flex overflow-hidden">
        {/* File tree */}
        {showFileTree && <FileTree provider={provider} />}

        {/* Editor panel */}
        <div className="flex flex-col border-r border-ps-border" style={{ width: `${leftWidth}%` }}>
          <FileTabs provider={provider} />
          {/* min-h-0 lets the editor shrink when a message bar opens above */}
          <div className="flex-1 min-h-0">
            <Editor />
          </div>
        </div>

        {/* Resizable splitter */}
        <div
          className="w-1 hover:w-1 bg-ps-border hover:bg-ps-primary cursor-col-resize flex-shrink-0 transition-colors"
          onMouseDown={handleMouseDown}
          style={isDragging ? { backgroundColor: 'var(--ps-primary, #6366f1)' } : undefined}
        />

        {/* Output panel */}
        <div className="flex flex-col" style={{ width: `${100 - leftWidth}%` }}>
          <OutputPanel />
        </div>
      </main>

      {/* Modals */}
      {showExamples && <ExampleGallery onPick={openExample} />}
      <ConfigPanel />
      <EnvVarsPanel />
    </div>
  );
}

export function App() {
  return (
    <ErrorBoundary>
      <PlaygroundLayout />
    </ErrorBoundary>
  );
}
