import { isNodeOfType, isTemplateExpression, type Program } from '@promptscript/core';

/** Marks a parameter which gets no value. */
const NOTHING = Symbol('nothing');

/** Marks a parameter which takes the whole value around it with it. */
const NO_VALUE = Symbol('no value');

/** What stands in the place of a parameter. */
export type StandIn = string | number | typeof NOTHING | typeof NO_VALUE;

/** A parameter has no value in its own file, so each of these can stand for it. */
const STAND_INS: readonly StandIn[] = ['x', 1, 'https://x', NOTHING, NO_VALUE];

const PLACEHOLDER = /\{\{([^{}]*)\}\}/g;

/**
 * A copy of a value with the stand-in in the place of each parameter. With `NOTHING` a
 * value which is one parameter is left out, and a text loses only the placeholder. A
 * value around it stays, so the findings about the rest of it stay too. With `NO_VALUE`
 * a value with a parameter is left out also when it has more than that, such as a path
 * or a name. Prose stays, it has spaces and can hold findings of its own.
 */
function fill(
  node: unknown,
  params: ReadonlySet<string>,
  standIn: StandIn,
  used: { any: boolean }
): unknown {
  const leftOut = standIn === NOTHING || standIn === NO_VALUE;
  const inText = (text: string): string =>
    text.replace(PLACEHOLDER, (written, name: string) => {
      if (!params.has(name.trim())) return written;
      used.any = true;
      return leftOut ? '' : String(standIn);
    });
  const visit = (value: unknown): unknown => {
    if (typeof value === 'string') {
      const text = inText(value);
      const whole = text === '' && value.lastIndexOf('{{') === 0;
      const part = standIn === NO_VALUE && text !== value && !/\s/.test(text);
      return whole || part ? NOTHING : text;
    }
    if (Array.isArray(value)) {
      return value.map(visit).filter((item) => item !== NOTHING);
    }
    if (typeof value !== 'object' || value === null) return value;
    if (isTemplateExpression(value)) {
      if (!params.has(value.name)) return value;
      used.any = true;
      return leftOut ? NOTHING : standIn;
    }
    // A text node cannot be without its text
    if (isNodeOfType(value, 'TextContent')) return { ...value, value: inText(value.value) };
    return Object.fromEntries(
      Object.entries(value)
        .map(([key, child]): [string, unknown] => [key, visit(child)])
        .filter(([, child]) => child !== NOTHING)
    );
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
