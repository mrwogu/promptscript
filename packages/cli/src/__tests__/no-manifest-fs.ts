function notFound(): Promise<never> {
  return Promise.reject(Object.assign(new Error('ENOENT'), { code: 'ENOENT' }));
}

/** The reads of a mocked `node:fs/promises` for a project without a generated files manifest. */
export function projectWithoutManifest(readFile: (...args: unknown[]) => unknown) {
  return {
    readFile: (...args: unknown[]): unknown =>
      String(args[0]).endsWith('.promptscript-generated.json') ? notFound() : readFile(...args),
    realpath: (path: string): Promise<string> => Promise.resolve(path),
    lstat: notFound,
    access: notFound,
    readdir: notFound,
  };
}
