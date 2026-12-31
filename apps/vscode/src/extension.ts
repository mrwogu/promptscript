import { window, workspace, type ExtensionContext } from 'vscode';
import {
  LanguageClient,
  State,
  TransportKind,
  type LanguageClientOptions,
  type ServerOptions,
} from 'vscode-languageclient/node';

let client: LanguageClient | undefined;

export async function activate(context: ExtensionContext): Promise<void> {
  const output = window.createOutputChannel('PromptScript');
  context.subscriptions.push(output);

  // The bundled server only. No program of the opened project is ever started.
  const server = {
    module: context.asAbsolutePath('dist/server.js'),
    transport: TransportKind.ipc,
    // Else the client runs the server in the folder of the opened project
    options: { cwd: context.extensionPath },
  };
  // Everything which the server resolves a project from
  const watcher = workspace.createFileSystemWatcher(
    '**/{*.prs,*.md,promptscript.{yaml,yml,lock},.promptscriptrc.{yaml,yml}}'
  );
  // A folder which is renamed or deleted gives one event, for the folder. The server sorts them out
  const names = workspace.createFileSystemWatcher('**/*', false, true, false);
  context.subscriptions.push(watcher, names);
  const serverOptions: ServerOptions = { run: server, debug: server };
  const clientOptions: LanguageClientOptions = {
    documentSelector: [{ language: 'promptscript' }],
    outputChannel: output,
    // A function, since a new server after a crash has to know the trust of then
    initializationOptions: () => ({
      diagnostics: {
        enable: workspace.getConfiguration('promptscript').get('diagnostics.enable', true),
      },
      trusted: workspace.isTrusted,
    }),
    synchronize: { configurationSection: 'promptscript', fileEvents: [watcher, names] },
  };

  client = new LanguageClient('promptscript', 'PromptScript', serverOptions, clientOptions);
  // A new server knows only the open files, so the findings of the old one go
  context.subscriptions.push(
    client.onDidChangeState(({ newState }) => {
      if (newState === State.Stopped) client?.diagnostics?.clear();
    })
  );
  // The server resolves projects only in a workspace which the user trusts
  context.subscriptions.push(
    workspace.onDidGrantWorkspaceTrust(() => {
      // A server which does not run now gets the trust when it starts
      client?.sendNotification('promptscript/trusted').catch(() => undefined);
    })
  );
  await client.start();
}

export async function deactivate(): Promise<void> {
  await client?.stop();
  client = undefined;
}
