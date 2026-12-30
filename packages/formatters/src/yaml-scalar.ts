import { parse as parseYaml } from 'yaml';

/** A double quoted YAML scalar. JSON leaves some characters raw that YAML rejects. */
export function yamlDoubleQuotedScalar(value: string): string {
  return JSON.stringify(value).replaceAll(
    /\p{Cc}/gu,
    (char) => String.raw`\u${char.codePointAt(0)!.toString(16).padStart(4, '0')}`
  );
}

/**
 * `written` when YAML 1.1 and 1.2 readers both read it back as `value`, else `value`
 * double quoted. A raw control character is never kept: `yaml` reads a lone CR as
 * text, but it is a line break. A plain `=`, `<<` or tab fails in PyYAML, not in `yaml`.
 */
export function yamlScalarKeptIfExact(written: string, value: string): string {
  const unsafe = written === value ? /^(?:=|<<)$|\p{Cc}/u : /(?!\t)\p{Cc}/u;
  const exact =
    !unsafe.test(value) &&
    (['1.1', '1.2'] as const).every((version) => {
      try {
        const options = { version, logLevel: 'error' } as const;
        // At the end of a document `yaml` takes a quoted scalar which is not closed
        const parsed = parseYaml(`key: ${written}\nend: 1`, options) as { key?: unknown };
        return parsed.key === value;
      } catch {
        return false;
      }
    });
  return exact ? written : yamlDoubleQuotedScalar(value);
}
