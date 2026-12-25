/** Escape a value for use inside a TOML basic string. */
export function escapeTomlString(value: string): string {
  const escaped = value.replaceAll('\\', String.raw`\\`).replaceAll('"', String.raw`\"`);
  return escapeTomlControls(escaped, '\t');
}

/** A TOML key, quoted unless it can be written bare. */
export function tomlKey(key: string): string {
  return /^[A-Za-z0-9_-]+$/.test(key) ? key : `"${escapeTomlString(key)}"`;
}

/** A TOML multi-line basic string which starts on its own line. CRLF is read as LF. */
export function tomlMultilineString(value: string): string {
  const quoted = value
    .replaceAll('\r\n', '\n')
    .replaceAll('\\', String.raw`\\`)
    .replaceAll('"""', String.raw`\"\"\"`);
  return `"""\n${escapeTomlControls(quoted, '\t\n')}"""`;
}

/** Write as escapes the control characters that a TOML string cannot hold. */
function escapeTomlControls(value: string, kept: string): string {
  const escapes: Record<string, string> = { '\n': String.raw`\n`, '\r': String.raw`\r` };
  return value.replaceAll(/\p{Cc}/gu, (char) => {
    if (kept.includes(char)) return char;
    const code = char.codePointAt(0)!.toString(16).padStart(4, '0');
    return escapes[char] ?? String.raw`\u` + code;
  });
}
