import { describe, expect, it } from 'vitest';
import { FilledText } from '../filled-text.js';
import { interpolateAST, interpolateContent, interpolateText } from '../template.js';
import type { TemplateContext } from '../template.js';
import type { Program, SourceLocation, TextContent } from '../types/index.js';

const loc: SourceLocation = { file: 'a.prs', line: 1, column: 1, offset: 0 };
const context = (value: string, filled?: FilledText): TemplateContext => ({
  params: new Map([['name', value]]),
  sourceFile: 'a.prs',
  args: [{ type: 'ParamArgument', name: 'name', value, loc }],
  ...(filled && { filled }),
});
const text = (value: string): TextContent => ({ type: 'TextContent', value, loc });
const TOO_MUCH = "Parameter 'name' fills too much text in 'a.prs'";

describe('the limit for filled text', () => {
  it('should name the parameter, the file and the place of the argument', () => {
    const filled = new FilledText(110);

    expect(interpolateText('{{name}}', context('0123456789', filled))).toBe('0123456789');
    expect(() => interpolateText('{{name}}', context('', filled))).toThrow(
      expect.objectContaining({
        message: expect.stringContaining(TOO_MUCH) as string,
        location: loc,
      })
    );
  });

  it('should count a parameter which is the whole value', () => {
    const value = { type: 'TemplateExpression' as const, name: 'name', loc };
    const content = { type: 'ObjectContent' as const, properties: { value }, loc };

    expect(() => interpolateContent(content, context('0123', new FilledText(103)))).toThrow(
      TOO_MUCH
    );
  });

  it('should count each value of a list', () => {
    const params = new Map([['name', [['a'], { b: 'c' }]]]);
    const value = { type: 'TemplateExpression' as const, name: 'name', loc };
    const content = { type: 'ObjectContent' as const, properties: { value }, loc };
    const fill = (limit: number) => (): unknown =>
      interpolateContent(content, { params, sourceFile: 'a.prs', filled: new FilledText(limit) });

    expect(fill(502)).not.toThrow();
    expect(fill(501)).toThrow(TOO_MUCH);
  });

  it('should count a triple-quoted argument which is the whole value', () => {
    const params = new Map([['name', text('x'.repeat(1_000))]]);
    const value = { type: 'TemplateExpression' as const, name: 'name', loc };
    const content = { type: 'ObjectContent' as const, properties: { value }, loc };
    const filled = new FilledText(1_000);

    expect(() => interpolateContent(content, { params, sourceFile: 'a.prs', filled })).toThrow(
      TOO_MUCH
    );
    expect(filled.isExceeded).toBe(true);
  });

  it('should read a context whose fields are getters of its class', () => {
    class Context implements TemplateContext {
      get params(): TemplateContext['params'] {
        return new Map([['name', 'ok']]);
      }
      get sourceFile(): string {
        return 'a.prs';
      }
    }

    expect(interpolateText('{{name}}', new Context())).toBe('ok');
  });

  it('should count all texts of a file together', () => {
    const block = { type: 'Block' as const, name: 'context', content: text('{{name}}'), loc };
    const program: Program = {
      type: 'Program',
      blocks: [block, block],
      uses: [],
      extends: [],
      loc,
    };

    expect(() => interpolateAST(program, context('x', new FilledText(250)))).toThrow(TOO_MUCH);
  });

  it('should have a limit of its own without a shared count', () => {
    const million = 'x'.repeat(1_000_000);
    const places = (count: number): string => '{{name}}'.repeat(count);

    expect(interpolateText(places(3), context(million))).toHaveLength(3_000_000);
    expect(() => interpolateText(places(101), context(million))).toThrow(TOO_MUCH);
    expect(() => interpolateContent(text(places(101)), context(million))).toThrow(TOO_MUCH);
  });
});
