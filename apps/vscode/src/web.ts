/**
 * Entry of VS Code for the Web. There is no server there, and without this entry the
 * editor would not load the grammar of an extension which has a `main`.
 */
export function activate(): void {
  // Nothing to start, VS Code reads the grammar from package.json
}
