// Runs inside VS Code. It proves that the client starts the server and that both talk.
const assert = require('node:assert');
const { readFileSync, statSync } = require('node:fs');
const { join } = require('node:path');
const vscode = require('vscode');

async function waitFor(read) {
  for (let attempt = 0; attempt < 300; attempt++) {
    const value = read();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('Timed out after 30 s');
}

/** What the VSIX has to hold beside the code which the rest of the suite runs. */
function checkPackedFiles() {
  const { extensionPath } = vscode.extensions.getExtension('promptscript.promptscript-language');
  const notices = readFileSync(join(extensionPath, 'dist/THIRD-PARTY-NOTICES.txt'), 'utf-8');
  assert.match(notices, /NOTICES AND INFORMATION/);
  if (process.platform !== 'win32') {
    const script = statSync(join(extensionPath, 'dist/terminateProcess.sh'));
    assert.ok(script.mode & 0o111, 'terminateProcess.sh cannot be run');
  }
}

/** Ctrl+click on a local import, and none on a path out of the workspace. */
async function checkImports(folder) {
  const uri = vscode.Uri.joinPath(folder.uri, 'imports.prs');
  await vscode.workspace.openTextDocument(uri);
  const targetsAt = async (line) => {
    const found = await vscode.commands.executeCommand(
      'vscode.executeDefinitionProvider',
      uri,
      new vscode.Position(line, 8)
    );
    return found.map((location) => (location.uri ?? location.targetUri).path.split('/').pop());
  };
  assert.deepStrictEqual(await targetsAt(0), ['base.prs']);
  assert.deepStrictEqual(await targetsAt(1), []);
}

exports.run = async function run() {
  checkPackedFiles();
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

  const completion = await vscode.commands.executeCommand(
    'vscode.executeCompletionItemProvider',
    uri,
    new vscode.Position(2, 0)
  );
  const offered = completion.items.map((item) => item.label);
  assert.ok(offered.includes('@identity'), `Completion offered ${offered.join(', ')}`);

  await checkImports(folder);

  await vscode.workspace
    .getConfiguration('promptscript')
    .update('diagnostics.enable', false, vscode.ConfigurationTarget.Global);
  await waitFor(() => vscode.languages.getDiagnostics(uri).length === 0);
};
