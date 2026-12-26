/**
 * The path of the Monaco model of a file. Monaco reads it as a URI, so a name like
 * `my file:notes.prs` would not parse as it is.
 */
export function modelPath(file: string): string {
  const segments = file.replace(/\p{Surrogate}/gu, '\uFFFD').split('/');
  return `file://project/${segments.map(encodeURIComponent).join('/')}`;
}
