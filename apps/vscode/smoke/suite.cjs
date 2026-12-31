// Runs inside VS Code. It proves that the client starts the server and that both talk.
const assert = require('node:assert');
const vscode = require('vscode');

async function waitFor(read) {
  for (let attempt = 0; attempt < 300; attempt++) {
    const value = read();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('Timed out after 30 s');
}

exports.run = async function run() {
  const [folder] = vscode.workspace.workspaceFolders;
  const uri = vscode.Uri.joinPath(folder.uri, 'project.prs');
  await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(uri));

  const diagnostics = await waitFor(() => {
    const found = vscode.languages.getDiagnostics(uri);
    return found.length > 0 ? found : undefined;
  });
  assert.deepStrictEqual(
    diagnostics.map((diagnostic) => diagnostic.code),
    ['PS019']
  );

  const symbols = await vscode.commands.executeCommand('vscode.executeDocumentSymbolProvider', uri);
  assert.deepStrictEqual(
    symbols.map((symbol) => symbol.name),
    ['@meta', '@identty']
  );

  const edits = await vscode.commands.executeCommand('vscode.executeFormatDocumentProvider', uri, {
    tabSize: 2,
    insertSpaces: true,
  });
  assert.ok(edits.length > 0, 'Format Document gave no edit');

  await vscode.workspace
    .getConfiguration('promptscript')
    .update('diagnostics.enable', false, vscode.ConfigurationTarget.Global);
  await waitFor(() => vscode.languages.getDiagnostics(uri).length === 0);
};
