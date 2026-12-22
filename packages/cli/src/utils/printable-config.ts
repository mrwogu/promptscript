import { redactUrl, redactRepoUrl } from '@promptscript/resolver';

function hideSecret(key: string, value: unknown): unknown {
  return (key === 'token' || key === 'password') && typeof value === 'string' ? '***' : value;
}

/** Whether a string under this key is one URL: a URL field or a registry alias. */
function isUrlKey(key: string): boolean {
  return key === 'url' || key === 'fallbackUrl' || key.startsWith('@');
}

function hideCredentials(key: string, value: unknown): unknown {
  if (typeof value === 'string') {
    return isUrlKey(key) ? redactRepoUrl(value) : redactUrl(value);
  }
  if (key === 'auth' && typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([name, entry]) => [name, hideSecret(name, entry)])
    );
  }
  return value;
}

/** The config as JSON for a log: no URL credentials and no literal secrets. */
export function printableConfig(config: unknown): string {
  return JSON.stringify(config, hideCredentials, 2);
}
