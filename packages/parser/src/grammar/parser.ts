import { CstParser, EOF, type CstNode, type IToken } from 'chevrotain';
import {
  allTokens,
  At,
  Meta,
  Inherit,
  Use,
  As,
  Into,
  Extend,
  True,
  False,
  Null,
  Range,
  Enum,
  StringType,
  NumberType,
  BooleanType,
  PathReference,
  RelativePath,
  UrlPath,
  SshPath,
  LBrace,
  RBrace,
  LBracket,
  RBracket,
  LParen,
  RParen,
  Colon,
  Comma,
  Equals,
  Question,
  Bang,
  Dot,
  DotDot,
  Dash,
  StringLiteral,
  NumberLiteral,
  EnvVar,
  TextBlock,
  TemplateOpen,
  TemplateClose,
  Identifier,
} from '../lexer/tokens.js';
import { createErrorMessages } from './error-messages.js';

/** Stops a parse which already has enough errors. */
class ErrorLimitReached extends Error {}

/**
 * PromptScript CST Parser.
 *
 * Parses tokenized input into a Concrete Syntax Tree (CST).
 * Uses Chevrotain's CstParser with error recovery enabled.
 */
export class PromptScriptParser extends CstParser {
  /**
   * The source of the tokens in `input`, only for the texts of errors.
   *
   * @internal
   */
  public source = '';

  private errorsLeft = Infinity;

  constructor() {
    super(allTokens, {
      recoveryEnabled: true,
      maxLookahead: 3,
      nodeLocationTracking: 'full',
      errorMessageProvider: createErrorMessages(() => {
        // The parser asks for the text of each error before it saves it
        if (this.errorsLeft-- <= 0) throw new ErrorLimitReached();
        return this.source;
      }),
    });
    this.performSelfAnalysis();
  }

  /**
   * Parse tokens until there are more errors than `limit`. An error costs much more than a token,
   * and a text with a missing quote can have one in each line. Without a tree the limit is reached.
   *
   * @internal
   */
  public parseUpTo(limit: number, tokens: IToken[]): CstNode | undefined {
    this.input = tokens;
    this.errorsLeft = limit;
    try {
      return this.program();
    } catch (error) {
      if (!(error instanceof ErrorLimitReached)) throw error;
      // Chevrotain adds one for the tokens which are left
      this.errors = this.errors.slice(0, limit);
      return undefined;
    } finally {
      this.errorsLeft = Infinity;
    }
  }

  /**
   * program
   *   : metaBlock? (inheritDecl | useDecl | extendBlock | overrideBlock | block)*
   */
  public program = this.RULE('program', () => {
    this.OPTION(() => this.SUBRULE(this.metaBlock));
    this.MANY(() =>
      this.OR([
        { ALT: () => this.SUBRULE(this.inheritDecl) },
        { ALT: () => this.SUBRULE(this.useDecl) },
        { ALT: () => this.SUBRULE(this.extendBlock) },
        {
          ALT: () => this.SUBRULE(this.overrideBlock),
          GATE: () => this.isOverrideDirectiveAhead(),
        },
        { ALT: () => this.SUBRULE(this.block) },
      ])
    );
    // Consume EOF to ensure no trailing tokens are silently ignored
    this.CONSUME(EOF);
  });

  /**
   * metaBlock
   *   : '@' 'meta' '{' field* '}'
   */
  private metaBlock = this.RULE('metaBlock', () => {
    this.CONSUME(At);
    this.CONSUME(Meta);
    this.CONSUME(LBrace);
    this.MANY(() => this.SUBRULE(this.field, { ARGS: [true] }));
    this.CONSUME(RBrace);
  });

  /**
   * inheritDecl
   *   : '@' 'inherit' pathRef paramCallList?
   */
  private inheritDecl = this.RULE('inheritDecl', () => {
    this.CONSUME(At);
    this.CONSUME(Inherit);
    this.SUBRULE(this.pathRef);
    this.OPTION(() => this.SUBRULE(this.paramCallList));
  });

  /**
   * useDecl
   *   : '@' 'use' pathRef paramCallList? ('as' Identifier)? ('into' StringLiteral)?
   */
  private useDecl = this.RULE('useDecl', () => {
    this.CONSUME(At);
    this.CONSUME(Use);
    this.SUBRULE(this.pathRef);
    this.OPTION(() => this.SUBRULE(this.paramCallList));
    this.OPTION2(() => {
      this.CONSUME(As);
      this.CONSUME(Identifier);
    });
    this.OPTION3(() => {
      this.CONSUME(Into);
      this.CONSUME(StringLiteral);
    });
  });

  /**
   * block
   *   : '@' Identifier '{' blockContent '}'
   */
  private block = this.RULE('block', () => {
    this.CONSUME(At);
    this.CONSUME(Identifier);
    this.CONSUME(LBrace);
    this.SUBRULE(this.blockContent);
    this.CONSUME(RBrace);
  });

  /**
   * extendBlock
   *   : '@' 'extend' dotPath '{' blockContent '}'
   */
  private extendBlock = this.RULE('extendBlock', () => {
    this.CONSUME(At);
    this.CONSUME(Extend);
    this.SUBRULE(this.dotPath);
    this.CONSUME(LBrace);
    this.SUBRULE(this.blockContent);
    this.CONSUME(RBrace);
  });

  /**
   * overrideBlock
   *   : '@' Identifier dotPath '{' overrideBody '}'
   */
  private overrideBlock = this.RULE('overrideBlock', () => {
    this.CONSUME(At);
    this.CONSUME(Identifier);
    this.SUBRULE(this.dotPath);
    this.CONSUME(LBrace);
    this.SUBRULE(this.overrideBody);
    this.CONSUME(RBrace);
  });

  /**
   * overrideBody
   *   : blockContent | value
   */
  private overrideBody = this.RULE('overrideBody', () => {
    this.OR([
      {
        ALT: () => this.SUBRULE(this.blockContent),
        GATE: () => this.isOverrideBlockBodyAhead(),
      },
      { ALT: () => this.SUBRULE(this.value) },
    ]);
  });

  /**
   * blockContent
   *   : (TextBlock | restrictionItem | inlineUse | headerDirective | field)*
   */
  private blockContent = this.RULE('blockContent', () => {
    this.MANY(() =>
      this.OR([
        { ALT: () => this.CONSUME(TextBlock) },
        { ALT: () => this.SUBRULE(this.restrictionItem) },
        { ALT: () => this.SUBRULE(this.inlineUse), GATE: () => this.isInlineUseAhead() },
        {
          ALT: () => this.SUBRULE(this.headerDirective),
          GATE: () => this.isHeaderDirectiveAhead(),
        },
        { ALT: () => this.SUBRULE(this.field) },
      ])
    );
  });

  /**
   * inlineUse
   *   : '@' 'use' pathRef paramCallList? ('as' Identifier)? ('into' StringLiteral)?
   *
   * Same syntax as top-level useDecl but allowed within block content.
   */
  private inlineUse = this.RULE('inlineUse', () => {
    this.CONSUME(At);
    this.CONSUME(Use);
    this.SUBRULE(this.pathRef);
    this.OPTION(() => this.SUBRULE(this.paramCallList));
    this.OPTION2(() => {
      this.CONSUME(As);
      this.CONSUME(Identifier);
    });
    this.OPTION3(() => {
      this.CONSUME(Into);
      this.CONSUME(StringLiteral);
    });
  });

  /**
   * headerDirective
   *   : '@' 'header' Identifier? StringLiteral
   */
  private headerDirective = this.RULE('headerDirective', () => {
    this.CONSUME(At);
    this.CONSUME(Identifier);
    this.OPTION(() => this.CONSUME2(Identifier));
    this.CONSUME(StringLiteral);
  });

  /**
   * restrictionItem
   *   : '-' StringLiteral
   */
  private restrictionItem = this.RULE('restrictionItem', () => {
    this.CONSUME(Dash);
    this.CONSUME(StringLiteral);
  });

  /**
   * field
   *   : (Identifier | StringLiteral | StringType | NumberType | BooleanType) ('?' | '!')? ':' value ('=' value)?
   *
   * Note: StringType/NumberType/BooleanType are also valid field keys (e.g., { string: "value" })
   */
  private field = this.RULE('field', (isMetaField?: boolean) => {
    const takesParamDefs = isMetaField === true && this.isParamsKeyAhead();
    this.OR([
      { ALT: () => this.CONSUME(Identifier) },
      { ALT: () => this.CONSUME(StringLiteral) },
      { ALT: () => this.CONSUME(StringType) },
      { ALT: () => this.CONSUME(NumberType) },
      { ALT: () => this.CONSUME(BooleanType) },
    ]);
    this.OPTION(() =>
      this.OR2([{ ALT: () => this.CONSUME(Question) }, { ALT: () => this.CONSUME(Bang) }])
    );
    this.CONSUME(Colon);
    this.SUBRULE(this.value, { ARGS: [takesParamDefs] });
    this.OPTION2(() => {
      this.CONSUME(Equals);
      this.SUBRULE2(this.value);
    });
  });

  /**
   * value
   *   : StringLiteral | NumberLiteral | EnvVar | True | False | Null
   *   | TextBlock | array | paramDefList | object | typeExpr | templateExpr | Identifier
   *
   * Note: paramDefList must come before object since both start with LBrace,
   * and paramDefList is more specific (contains paramType like 'string', 'number', 'boolean').
   * Only the `params` field of the meta block declares parameters. Everywhere else
   * the same text is an object.
   */
  private value = this.RULE('value', (takesParamDefs?: boolean) => {
    this.OR([
      { ALT: () => this.CONSUME(StringLiteral) },
      { ALT: () => this.CONSUME(NumberLiteral) },
      { ALT: () => this.CONSUME(EnvVar) },
      { ALT: () => this.CONSUME(True) },
      { ALT: () => this.CONSUME(False) },
      { ALT: () => this.CONSUME(Null) },
      { ALT: () => this.CONSUME(TextBlock) },
      { ALT: () => this.SUBRULE(this.array) },
      {
        ALT: () => this.SUBRULE(this.paramDefList),
        GATE: () => takesParamDefs === true && this.isParamDefListAhead(),
      },
      { ALT: () => this.SUBRULE(this.object) },
      { ALT: () => this.SUBRULE(this.typeExpr) },
      { ALT: () => this.SUBRULE(this.templateExpr) },
      { ALT: () => this.CONSUME(Identifier) },
    ]);
  });

  /**
   * Check if we're about to parse an inlineUse.
   * An inlineUse starts with '@' followed by 'use'.
   */
  private isInlineUseAhead(): boolean {
    const first = this.LA(1);
    if (!first || first.tokenType?.name !== 'At') return false;
    const second = this.LA(2);
    return second?.tokenType?.name === 'Use';
  }

  private isHeaderDirectiveAhead(): boolean {
    const first = this.LA(1);
    if (!first || first.tokenType?.name !== 'At') return false;
    const second = this.LA(2);
    return second?.tokenType?.name === 'Identifier' && second.image === 'header';
  }

  private isOverrideDirectiveAhead(): boolean {
    const at = this.LA(1);
    const directive = this.LA(2);
    const target = this.LA(3);
    return (
      at?.tokenType?.name === 'At' &&
      directive?.tokenType?.name === 'Identifier' &&
      directive.image === 'override' &&
      target?.tokenType?.name !== 'LBrace'
    );
  }

  private isOverrideBlockBodyAhead(): boolean {
    const first = this.LA(1);
    if (!first) return false;
    const firstType = first.tokenType?.name;
    if (['RBrace', 'Dash', 'At', 'TextBlock'].includes(firstType ?? '')) {
      return true;
    }

    if (
      ['Identifier', 'StringLiteral', 'StringType', 'NumberType', 'BooleanType'].includes(
        firstType ?? ''
      )
    ) {
      const secondType = this.LA(2)?.tokenType?.name;
      return ['Colon', 'Question', 'Bang'].includes(secondType ?? '');
    }

    return false;
  }

  /** True when the field about to be parsed is named `params`, quoted or not. */
  private isParamsKeyAhead(): boolean {
    return ['params', '"params"', "'params'"].includes(this.LA(1).image);
  }

  /**
   * Check if we're about to parse a paramDefList.
   * A paramDefList starts with '{' and contains paramDef entries like 'name: string'.
   */
  private isParamDefListAhead(): boolean {
    // Look ahead to see if this is a param definition list
    // Format: { identifier '?'? ':' (string|number|boolean|enum) }
    const tokens = this.LA(1);
    if (!tokens || tokens.tokenType?.name !== 'LBrace') return false;

    // Check for identifier followed by optional '?' and ':'
    const second = this.LA(2);
    if (!second || second.tokenType?.name !== 'Identifier') return false;

    const third = this.LA(3);
    if (!third) return false;

    // Could be 'name:' or 'name?:'
    if (third.tokenType?.name === 'Colon') {
      const fourth = this.LA(4);
      if (!fourth) return false;
      // Check if followed by a type keyword
      return ['StringType', 'NumberType', 'BooleanType', 'Enum'].includes(
        fourth.tokenType?.name ?? ''
      );
    }

    if (third.tokenType?.name === 'Question') {
      const fourth = this.LA(4);
      if (!fourth || fourth.tokenType?.name !== 'Colon') return false;
      const fifth = this.LA(5);
      if (!fifth) return false;
      return ['StringType', 'NumberType', 'BooleanType', 'Enum'].includes(
        fifth.tokenType?.name ?? ''
      );
    }

    return false;
  }

  /**
   * array
   *   : '[' (value (',' value?)*)? ']'
   */
  private array = this.RULE('array', () => {
    this.CONSUME(LBracket);
    this.OPTION(() => {
      this.SUBRULE(this.value);
      this.MANY(() => {
        this.CONSUME(Comma);
        this.OPTION2(() => this.SUBRULE2(this.value));
      });
    });
    this.CONSUME(RBracket);
  });

  /**
   * object
   *   : '{' (field ','?)* '}'
   */
  private object = this.RULE('object', () => {
    this.CONSUME(LBrace);
    this.MANY(() => {
      this.SUBRULE(this.field);
      this.OPTION(() => this.CONSUME(Comma));
    });
    this.CONSUME(RBrace);
  });

  /**
   * typeExpr
   *   : rangeType | enumType | 'string' | 'number' | 'boolean'
   *
   * The primitive keywords mirror paramType so a typed field carries the same
   * annotations whether it is declared in a block body or in a paramDefList.
   */
  private typeExpr = this.RULE('typeExpr', () => {
    this.OR([
      { ALT: () => this.SUBRULE(this.rangeType) },
      { ALT: () => this.SUBRULE(this.enumType) },
      { ALT: () => this.CONSUME(StringType) },
      { ALT: () => this.CONSUME(NumberType) },
      { ALT: () => this.CONSUME(BooleanType) },
    ]);
  });

  /**
   * rangeType
   *   : 'range' '(' NumberLiteral '..' NumberLiteral ')'
   */
  private rangeType = this.RULE('rangeType', () => {
    this.CONSUME(Range);
    this.CONSUME(LParen);
    this.CONSUME(NumberLiteral);
    this.CONSUME(DotDot);
    this.CONSUME2(NumberLiteral);
    this.CONSUME(RParen);
  });

  /**
   * enumType
   *   : 'enum' '(' StringLiteral (',' StringLiteral)* ')'
   */
  private enumType = this.RULE('enumType', () => {
    this.CONSUME(Enum);
    this.CONSUME(LParen);
    this.CONSUME(StringLiteral);
    this.MANY(() => {
      this.CONSUME(Comma);
      this.CONSUME2(StringLiteral);
    });
    this.CONSUME(RParen);
  });

  /**
   * pathRef
   *   : PathReference | RelativePath | UrlPath | SshPath
   */
  private pathRef = this.RULE('pathRef', () => {
    this.OR([
      { ALT: () => this.CONSUME(PathReference) },
      { ALT: () => this.CONSUME(RelativePath) },
      { ALT: () => this.CONSUME(UrlPath) },
      { ALT: () => this.CONSUME(SshPath) },
    ]);
  });

  /**
   * dotPath
   *   : Identifier ('.' Identifier)*
   */
  private dotPath = this.RULE('dotPath', () => {
    this.CONSUME(Identifier);
    this.MANY(() => {
      this.CONSUME(Dot);
      this.CONSUME2(Identifier);
    });
  });

  // ============================================================
  // Template Parameter Rules
  // ============================================================

  /**
   * paramCallList (for @inherit/@use calls)
   *   : '(' (paramArg (',' paramArg)*)? ')'
   */
  private paramCallList = this.RULE('paramCallList', () => {
    this.CONSUME(LParen);
    this.OPTION(() => {
      this.SUBRULE(this.paramArg);
      this.MANY(() => {
        this.CONSUME(Comma);
        this.SUBRULE2(this.paramArg);
      });
    });
    this.CONSUME(RParen);
  });

  /**
   * paramArg
   *   : Identifier ':' value
   */
  private paramArg = this.RULE('paramArg', () => {
    this.CONSUME(Identifier);
    this.CONSUME(Colon);
    this.SUBRULE(this.value);
  });

  /**
   * paramDefList (for @meta { params: {...} })
   *   : '{' (paramDef ','?)* '}'
   */
  private paramDefList = this.RULE('paramDefList', () => {
    this.CONSUME(LBrace);
    this.MANY(() => {
      this.SUBRULE(this.paramDef);
      this.OPTION(() => this.CONSUME(Comma));
    });
    this.CONSUME(RBrace);
  });

  /**
   * paramDef
   *   : Identifier '?'? ':' paramType ('=' value)?
   */
  private paramDef = this.RULE('paramDef', () => {
    this.CONSUME(Identifier);
    this.OPTION(() => this.CONSUME(Question));
    this.CONSUME(Colon);
    this.SUBRULE(this.paramType);
    this.OPTION2(() => {
      this.CONSUME(Equals);
      this.SUBRULE(this.value);
    });
  });

  /**
   * paramType
   *   : 'string' | 'number' | 'boolean' | enumType
   */
  private paramType = this.RULE('paramType', () => {
    this.OR([
      { ALT: () => this.CONSUME(StringType) },
      { ALT: () => this.CONSUME(NumberType) },
      { ALT: () => this.CONSUME(BooleanType) },
      { ALT: () => this.SUBRULE(this.enumType) },
    ]);
  });

  /**
   * templateExpr
   *   : '{{' Identifier '}}'
   */
  private templateExpr = this.RULE('templateExpr', () => {
    this.CONSUME(TemplateOpen);
    this.CONSUME(Identifier);
    this.CONSUME(TemplateClose);
  });
}

/**
 * Create an isolated parser instance for one parse request.
 *
 * Chevrotain stores input and diagnostics on the parser instance, so callers
 * must not share an instance across parse requests.
 */
export function createParser(): PromptScriptParser {
  return new PromptScriptParser();
}

/**
 * Legacy parser instance kept for direct consumers of the parser API.
 *
 * Parse helpers use pooled instances so request state never leaks between calls.
 *
 * @deprecated Shared instance: Chevrotain stores input, errors, and rule stacks
 * on the parser, so concurrent or reentrant use cross-contaminates results. Call
 * {@link createParser} to obtain an instance scoped to one parse request.
 */
export const parser = createParser();
