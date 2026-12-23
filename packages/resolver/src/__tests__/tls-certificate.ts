/**
 * A certificate for the local https servers of the tests, made by openssl.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface TestCertificate {
  /** The certificate file, for `GIT_SSL_CAINFO` */
  path: string;
  key: Buffer;
  cert: Buffer;
}

/** A certificate of one day for 127.0.0.1 and localhost in the folder. */
export function makeTestCertificate(folder: string): TestCertificate {
  const path = join(folder, 'cert.pem');
  const key = join(folder, 'key.pem');
  execFileSync(
    'openssl',
    [
      ...['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=test'],
      ...['-addext', 'subjectAltName=IP:127.0.0.1,DNS:localhost'],
      ...['-keyout', key, '-out', path],
    ],
    { stdio: 'pipe' }
  );
  return { path, key: readFileSync(key), cert: readFileSync(path) };
}
