import { parse } from '@promptscript/parser';

export interface DeclaredSyntax {
  /** The `syntax` value of `@meta` as written, if it is a string. */
  syntax?: string;
  /** Where that `@meta` starts. */
  metaOffset?: number;
}

/** The syntax version a source declares, or undefined when the source does not parse. */
export function readDeclaredSyntax(content: string, filename: string): DeclaredSyntax | undefined {
  const { ast } = parse(content, { filename });
  if (!ast) return undefined;
  const syntax = ast.meta?.fields['syntax'];
  return typeof syntax === 'string' ? { syntax, metaOffset: ast.meta?.loc.offset } : {};
}
