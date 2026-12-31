import { readMarkdownSource, type MarkdownSource } from './frontmatter.js';
import { isTable, tableOf, type Table } from './foreign-project.js';
import { targetOf } from './rulesync-tools.js';

type Check = (value: unknown) => boolean;

const isSwitch: Check = (value) => typeof value === 'boolean';
export const isNameList: Check = (value) =>
  Array.isArray(value) && value.every((item) => typeof item === 'string');
/** An empty value gives no globs, as in the files of Cursor. */
const isGlobs: Check = (value) => value === null || typeof value === 'string' || isNameList(value);

/** Keys which can limit who gets a file or what it is for, with the values which are understood. */
const SHARED_CHECKS: Readonly<Record<string, Check>> = {
  targets: isNameList,
  root: isSwitch,
  localRoot: isSwitch,
  globs: isGlobs,
  paths: isGlobs,
  'disable-model-invocation': isSwitch,
  'user-invocable': isSwitch,
};
/** The same in the section of a tool */
const SECTION_CHECKS: Readonly<Record<string, Check>> = {
  enabled: isSwitch,
  disabled: isSwitch,
  disable: isSwitch,
  'disable-model-invocation': isSwitch,
  'user-invocable': isSwitch,
  paths: isGlobs,
  globs: isGlobs,
  policy: (value) => {
    const { allow_implicit_invocation: isAllowed } = tableOf(value);
    return isTable(value) && (isAllowed === undefined || isSwitch(isAllowed));
  },
};

/** The first key with a value which is not understood. */
export function unknownValue(
  fields: Table,
  checks: Readonly<Record<string, Check>>
): string | undefined {
  return Object.keys(checks).find((key) => fields[key] !== undefined && !checks[key]!(fields[key]));
}

function unknownInSection(tool: string, section: unknown): string | undefined {
  if (targetOf(tool) === undefined || section === null) return undefined;
  if (!isTable(section)) return tool;
  const key = unknownValue(section, SECTION_CHECKS);
  return key && `${tool}.${key}`;
}

const CURATED = '/.curated/';

/** Rulesync does not use the sections of the tools in a file which it has fetched. */
function withoutSections(fields: Table, file: string, notes: string[]): Table {
  const names = Object.keys(fields).filter((name) => targetOf(name) !== undefined);
  if (names.length === 0) return fields;
  notes.push(
    `${file}: rulesync does not use these sections, so they were not taken: ${names.join(', ')}.`
  );
  return Object.fromEntries(Object.entries(fields).filter(([name]) => !names.includes(name)));
}

/** The header and the text of a file. Undefined when it is left out, because a limit can be lost. */
export function readHeader(
  text: string,
  file: string,
  notes: string[]
): MarkdownSource | undefined {
  const source = readMarkdownSource(text);
  if (!source) {
    notes.push(
      `${file} was left out: its header was not understood, the frontmatter is not valid.`
    );
    return undefined;
  }
  const fields = file.includes(CURATED)
    ? withoutSections(source.fields, file, notes)
    : source.fields;
  const key =
    unknownValue(fields, SHARED_CHECKS) ??
    Object.keys(fields)
      .map((tool) => unknownInSection(tool, fields[tool]))
      .find((name) => name !== undefined);
  if (key === undefined) return { ...source, fields };
  notes.push(
    `${file} was left out: its header was not understood, the value of "${key}" is unknown.`
  );
  return undefined;
}
