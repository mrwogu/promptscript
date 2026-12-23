import { spawn } from 'node:child_process';
import type { IncomingMessage, ServerResponse } from 'node:http';

/** What `git http-backend` reads of a request. */
function cgiEnvironment(root: string, request: IncomingMessage): NodeJS.ProcessEnv {
  const { pathname, search } = new URL(request.url ?? '/', 'http://localhost');
  const headers = request.headers;
  return {
    ...process.env,
    REQUEST_METHOD: request.method,
    PATH_INFO: pathname,
    QUERY_STRING: search.slice(1),
    CONTENT_TYPE: headers['content-type'] ?? '',
    HTTP_CONTENT_ENCODING: headers['content-encoding'] ?? '',
    GIT_PROTOCOL: String(headers['git-protocol'] ?? ''),
    GIT_PROJECT_ROOT: root,
    GIT_HTTP_EXPORT_ALL: '1',
  };
}

/** Turn a CGI answer, headers and body in one, into the HTTP response. */
function sendCgiResponse(answer: Buffer, response: ServerResponse): void {
  const split = answer.indexOf('\r\n\r\n');
  const headers: Record<string, string> = {};
  for (const line of answer.subarray(0, split).toString().split('\r\n')) {
    const [name = '', value = ''] = line.split(': ', 2);
    headers[name] = value;
  }
  response.writeHead(Number.parseInt(headers['Status'] ?? '200', 10), headers);
  response.end(answer.subarray(split + 4));
}

/** Serve the bare repositories under `root` with Git's smart HTTP protocol. */
export function serveGit(root: string, request: IncomingMessage, response: ServerResponse): void {
  const backend = spawn('git', ['http-backend'], { env: cgiEnvironment(root, request) });
  request.pipe(backend.stdin);
  const chunks: Buffer[] = [];
  backend.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
  backend.on('close', () => sendCgiResponse(Buffer.concat(chunks), response));
}
