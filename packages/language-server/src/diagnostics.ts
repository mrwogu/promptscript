import { normalizeBlockAliases, type Program, type SourceLocation } from '@promptscript/core';
import { parse } from '@promptscript/parser';
import { Validator, type Severity } from '@promptscript/validator';
import { DiagnosticSeverity, type Diagnostic } from 'vscode-languageserver';
import { withStandIns } from './params.js';
import { splitLines, toRange } from './range.js';
import { RULE_READINGS, type FileFacts } from './rules.js';

const SEVERITIES: Readonly<Record<Severity, DiagnosticSeverity>> = {
  error: DiagnosticSeverity.Error,
  warning: DiagnosticSeverity.Warning,
  info: DiagnosticSeverity.Information,
};

const validator = new Validator({
  disableRules: Object.entries(RULE_READINGS)
    .filter(([, reading]) => reading.runs === 'project')
    .map(([id]) => id),
});

function toDiagnostic(
  code: string,
  severity: Severity,
  message: string,
  location: SourceLocation | undefined,
  lines: readonly string[]
): Diagnostic {
  return {
    range: toRange(location, lines),
    severity: SEVERITIES[severity],
    code,
    source: 'promptscript',
    message,
  };
}

function readFacts(ast: Program, fileName: string): FileFacts {
  // Only the content of some blocks has the list
  const usesInline = ast.blocks.some(({ content }) =>
    Boolean((content as { inlineUses?: unknown[] }).inlineUses?.length)
  );
  return {
    imports: Boolean(ast.inherit) || ast.uses.length > 0 || ast.extends.length > 0 || usesInline,
    inherits: Boolean(ast.inherit),
    hasMeta: Boolean(ast.meta),
    params: new Set(ast.meta?.params?.map(({ name }) => name)),
    isProjectFile: /(?:^|[/\\])project\.prs$/.test(fileName),
  };
}

function validate(program: Program, fileName: string, lines: readonly string[]): Diagnostic[] {
  const ast = normalizeBlockAliases(program);
  const facts = readFacts(ast, fileName);
  const key = ({ ruleId, message }: { ruleId: string; message: string }): string =>
    `${ruleId} ${message}`;
  // A finding which depends on the value of a parameter is left to the file which binds it
  const shared = withStandIns(ast, facts.params).map(
    (filled) => new Set(validator.validate(filled).all.map(key))
  );
  return validator
    .validate(ast)
    .all.filter(
      (found) =>
        // `${VAR}` and parameters are not filled in here, so a finding about such a value, or
        // one which quotes `${VAR}`, can be wrong
        !found.placeholders?.some((name) => name === '${' || facts.params.has(name)) &&
        !found.message.includes('${') &&
        !RULE_READINGS[found.ruleId]?.skip?.(found.message, facts) &&
        shared.every((keys) => keys.has(key(found)))
    )
    .map((found) => {
      const message = found.suggestion ? `${found.message}\n${found.suggestion}` : found.message;
      return toDiagnostic(found.ruleId, found.severity, message, found.location, lines);
    });
}

/**
 * The diagnostics of one file, from its text alone. A text with syntax errors
 * gives only those, because the rules would report the holes of the tree.
 *
 * @param text - Content of the file
 * @param fileName - Path or name of the file, for locations and the entry file check
 */
export function diagnose(text: string, fileName: string): Diagnostic[] {
  const lines = splitLines(text);
  const { ast, errors } = parse(text, { filename: fileName });
  if (!ast || errors.length > 0) {
    return errors.map((error) =>
      toDiagnostic(error.code, 'error', error.message, error.location, lines)
    );
  }
  return validate(ast, fileName, lines);
}
