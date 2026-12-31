import { window, workspace, type ExtensionContext } from 'vscode';
import {
  LanguageClient,
  TransportKind,
  type LanguageClientOptions,
  type ServerOptions,
} from 'vscode-languageclient/node';

let client: LanguageClient | undefined;

export async function activate(context: ExtensionContext): Promise<void> {
  const output = window.createOutputChannel('PromptScript');
  context.subscriptions.push(output);

  // The bundled server only. No program of the opened project is ever started.
  const server = { module: context.asAbsolutePath('dist/server.js'), transport: TransportKind.ipc };
  const serverOptions: ServerOptions = { run: server, debug: server };
  const clientOptions: LanguageClientOptions = {
    documentSelector: [{ language: 'promptscript' }],
    outputChannel: output,
    initializationOptions: {
      diagnostics: {
        enable: workspace.getConfiguration('promptscript').get('diagnostics.enable', true),
      },
    },
    synchronize: { configurationSection: 'promptscript' },
  };

  client = new LanguageClient('promptscript', 'PromptScript', serverOptions, clientOptions);
  await client.start();
}

export async function deactivate(): Promise<void> {
  await client?.stop();
  client = undefined;
}
