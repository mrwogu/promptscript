import { isTemplateExpression, type Program } from '@promptscript/core';

/** Marks a value which is left out. */
const LEFT_OUT = Symbol('left out');

/** What stands in the place of a parameter. */
export type StandIn = string | number | typeof LEFT_OUT;

/** A parameter has no value in its own file, so each of these can stand for it. */
const STAND_INS: readonly StandIn[] = ['x', 1, LEFT_OUT];

const PLACEHOLDER = /\{\{([^{}]*)\}\}/g;

function fill(
  node: unknown,
  params: ReadonlySet<string>,
  standIn: StandIn,
  used: { any: boolean }
): unknown {
  const filled = standIn === LEFT_OUT ? 'x' : String(standIn);
  const inText = (text: string): string =>
    text.replace(PLACEHOLDER, (written, name: string) => {
      if (!params.has(name.trim())) return written;
      used.any = true;
      return filled;
    });
  const visit = (value: unknown): unknown => {
    if (typeof value === 'string') {
      const text = inText(value);
      if (text === value) return value;
      return standIn === LEFT_OUT ? LEFT_OUT : text;
    }
    if (Array.isArray(value)) {
      return value.map(visit).filter((item) => item !== LEFT_OUT);
    }
    if (typeof value !== 'object' || value === null) return value;
    if (isTemplateExpression(value as never)) {
      const { name } = value as { name: string };
      if (!params.has(name)) return value;
      used.any = true;
      return standIn;
    }
    const entries = Object.entries(value).map(([key, child]): [string, unknown] => {
      // Prose stays, so that a finding about the rest of it stays too
      const isProse = key === 'value' && (value as { type?: string }).type === 'TextContent';
      return [key, isProse ? inText(child as string) : visit(child)];
    });
    // A node without its value, such as a field of a block, goes with it
    if (entries.some(([key, child]) => key === 'value' && child === LEFT_OUT)) return LEFT_OUT;
    return Object.fromEntries(entries.filter(([, child]) => child !== LEFT_OUT));
  };
  return visit(node);
}

/**
 * The program as it could look with values for the parameters of `@meta`, one for each
 * stand-in. Empty when no value holds a parameter. A finding which not all of them share
 * depends on what gets bound, so one file can not judge it.
 */
export function withStandIns(program: Program, params: ReadonlySet<string>): Program[] {
  if (params.size === 0) return [];
  const used = { any: false };
  const { meta, ...rest } = program;
  const filled = STAND_INS.map(
    (standIn) =>
      ({ ...(fill(rest, params, standIn, used) as Omit<Program, 'meta'>), meta }) as Program
  );
  return used.any ? filled : [];
}
