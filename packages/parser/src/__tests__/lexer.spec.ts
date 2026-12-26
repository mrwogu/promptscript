import { describe, it, expect } from 'vitest';
import { tokenize } from '../lexer/index.js';
import {
  Meta,
  Inherit,
  Use,
  As,
  Extend,
  True,
  False,
  Null,
  Range,
  Enum,
  At,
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
  TextBlock,
  Identifier,
  PathReference,
  RelativePath,
  SshPath,
  UrlPath,
  EnvVar,
} from '../lexer/tokens.js';

describe('PSLexer', () => {
  describe('basic tokenization', () => {
    it('should tokenize whitespace and skip it', () => {
      const result = tokenize('   \n\t  ');
      expect(result.tokens).toHaveLength(0);
      expect(result.errors).toHaveLength(0);
    });

    it('should skip line comments', () => {
      const result = tokenize('# This is a comment\nmeta');
      expect(result.tokens).toHaveLength(1);
      expect(result.tokens[0]!.tokenType).toBe(Meta);
    });
  });

  describe('keywords', () => {
    it('should tokenize all keywords', () => {
      const keywords = [
        { text: 'meta', type: Meta },
        { text: 'inherit', type: Inherit },
        { text: 'use', type: Use },
        { text: 'as', type: As },
        { text: 'extend', type: Extend },
        { text: 'true', type: True },
        { text: 'false', type: False },
        { text: 'null', type: Null },
        { text: 'range', type: Range },
        { text: 'enum', type: Enum },
      ];

      for (const { text, type } of keywords) {
        const result = tokenize(text);
        expect(result.tokens).toHaveLength(1);
        expect(result.tokens[0]!.tokenType).toBe(type);
      }
    });

    it('should tokenize keywords within identifiers as identifiers', () => {
      const result = tokenize('metadata');
      expect(result.tokens).toHaveLength(1);
      expect(result.tokens[0]!.tokenType).toBe(Identifier);
      expect(result.tokens[0]!.image).toBe('metadata');
    });
  });

  describe('symbols', () => {
    it('should tokenize all symbols', () => {
      const symbols = [
        { text: '@', type: At },
        { text: '{', type: LBrace },
        { text: '}', type: RBrace },
        { text: '[', type: LBracket },
        { text: ']', type: RBracket },
        { text: '(', type: LParen },
        { text: ')', type: RParen },
        { text: ':', type: Colon },
        { text: ',', type: Comma },
        { text: '=', type: Equals },
        { text: '?', type: Question },
        { text: '!', type: Bang },
        { text: '.', type: Dot },
        { text: '..', type: DotDot },
      ];

      for (const { text, type } of symbols) {
        const result = tokenize(text);
        expect(result.tokens).toHaveLength(1);
        expect(result.tokens[0]!.tokenType).toBe(type);
      }
    });

    it('should tokenize dash before non-digit', () => {
      const result = tokenize('- "text"');
      expect(result.tokens).toHaveLength(2);
      expect(result.tokens[0]!.tokenType).toBe(Dash);
      expect(result.tokens[1]!.tokenType).toBe(StringLiteral);
    });
  });

  describe('literals', () => {
    it('should tokenize double-quoted strings', () => {
      const result = tokenize('"hello world"');
      expect(result.tokens).toHaveLength(1);
      expect(result.tokens[0]!.tokenType).toBe(StringLiteral);
      expect(result.tokens[0]!.image).toBe('"hello world"');
    });

    it('should tokenize single-quoted strings', () => {
      const result = tokenize("'hello world'");
      expect(result.tokens).toHaveLength(1);
      expect(result.tokens[0]!.tokenType).toBe(StringLiteral);
      expect(result.tokens[0]!.image).toBe("'hello world'");
    });

    it('should tokenize strings with escape sequences', () => {
      const result = tokenize('"hello\\nworld"');
      expect(result.tokens).toHaveLength(1);
      expect(result.tokens[0]!.tokenType).toBe(StringLiteral);
      expect(result.tokens[0]!.image).toBe('"hello\\nworld"');
    });

    it('should tokenize integer numbers', () => {
      const result = tokenize('42');
      expect(result.tokens).toHaveLength(1);
      expect(result.tokens[0]!.tokenType).toBe(NumberLiteral);
      expect(result.tokens[0]!.image).toBe('42');
    });

    it('should tokenize negative numbers', () => {
      const result = tokenize('-42');
      expect(result.tokens).toHaveLength(1);
      expect(result.tokens[0]!.tokenType).toBe(NumberLiteral);
      expect(result.tokens[0]!.image).toBe('-42');
    });

    it('should tokenize decimal numbers', () => {
      const result = tokenize('3.14');
      expect(result.tokens).toHaveLength(1);
      expect(result.tokens[0]!.tokenType).toBe(NumberLiteral);
      expect(result.tokens[0]!.image).toBe('3.14');
    });
  });

  describe('text blocks', () => {
    it('should tokenize multi-line text blocks', () => {
      const result = tokenize('"""hello\nworld"""');
      expect(result.tokens).toHaveLength(1);
      expect(result.tokens[0]!.tokenType).toBe(TextBlock);
      expect(result.tokens[0]!.image).toBe('"""hello\nworld"""');
    });

    it('should tokenize empty text blocks', () => {
      const result = tokenize('""""""');
      expect(result.tokens).toHaveLength(1);
      expect(result.tokens[0]!.tokenType).toBe(TextBlock);
    });
  });

  describe('path references', () => {
    it('should tokenize absolute path references', () => {
      const result = tokenize('@core/guards/compliance');
      expect(result.tokens).toHaveLength(1);
      expect(result.tokens[0]!.tokenType).toBe(PathReference);
      expect(result.tokens[0]!.image).toBe('@core/guards/compliance');
    });

    it('should tokenize versioned path references', () => {
      const result = tokenize('@core/lib@1.0.0');
      expect(result.tokens).toHaveLength(1);
      expect(result.tokens[0]!.tokenType).toBe(PathReference);
      expect(result.tokens[0]!.image).toBe('@core/lib@1.0.0');
    });

    it('should tokenize relative paths', () => {
      const result = tokenize('./local/file');
      expect(result.tokens).toHaveLength(1);
      expect(result.tokens[0]!.tokenType).toBe(RelativePath);
      expect(result.tokens[0]!.image).toBe('./local/file');
    });

    it('should tokenize parent relative paths', () => {
      const result = tokenize('../parent/file');
      expect(result.tokens).toHaveLength(1);
      expect(result.tokens[0]!.tokenType).toBe(RelativePath);
      expect(result.tokens[0]!.image).toBe('../parent/file');
    });
  });

  describe('SshPath token', () => {
    it('should lex an SCP-style Git path', () => {
      const result = tokenize('git@github.com:acme/private-skills/security');
      expect(result.errors).toHaveLength(0);
      expect(result.tokens).toHaveLength(1);
      expect(result.tokens[0]!.tokenType).toBe(SshPath);
      expect(result.tokens[0]!.image).toBe('git@github.com:acme/private-skills/security');
    });

    it('should lex an SCP-style Git path with a scope and a version', () => {
      const result = tokenize('git@github.com:acme/skills/@fragments/security@1.2.0');
      expect(result.errors).toHaveLength(0);
      expect(result.tokens).toHaveLength(1);
      expect(result.tokens[0]!.tokenType).toBe(SshPath);
      expect(result.tokens[0]!.image).toBe('git@github.com:acme/skills/@fragments/security@1.2.0');
    });
  });

  describe('EnvVar token', () => {
    it('should lex an environment variable reference', () => {
      const result = tokenize('${API_KEY}');
      expect(result.errors).toHaveLength(0);
      expect(result.tokens).toHaveLength(1);
      expect(result.tokens[0]!.tokenType).toBe(EnvVar);
      expect(result.tokens[0]!.image).toBe('${API_KEY}');
    });

    it('should lex an environment variable reference with a fallback', () => {
      const result = tokenize('${PORT:-3000}');
      expect(result.errors).toHaveLength(0);
      expect(result.tokens).toHaveLength(1);
      expect(result.tokens[0]!.tokenType).toBe(EnvVar);
      expect(result.tokens[0]!.image).toBe('${PORT:-3000}');
    });

    it('should reject a name that starts with a digit', () => {
      const result = tokenize('${1PORT}');
      expect(result.errors.length).toBeGreaterThan(0);
    });
  });

  describe('UrlPath token', () => {
    it('should lex a basic URL path', () => {
      const result = tokenize('github.com/acme/repo/standards/security');
      expect(result.errors).toHaveLength(0);
      expect(result.tokens).toHaveLength(1);
      expect(result.tokens[0]!.tokenType).toBe(UrlPath);
      expect(result.tokens[0]!.image).toBe('github.com/acme/repo/standards/security');
    });

    it('should lex a URL path with exact semver version suffix', () => {
      const result = tokenize('github.com/acme/repo/path@1.2.0');
      expect(result.errors).toHaveLength(0);
      expect(result.tokens).toHaveLength(1);
      expect(result.tokens[0]!.tokenType).toBe(UrlPath);
      expect(result.tokens[0]!.image).toBe('github.com/acme/repo/path@1.2.0');
    });

    it('should lex a URL path with semver range version suffix', () => {
      const result = tokenize('github.com/acme/repo/path@^1.0.0');
      expect(result.errors).toHaveLength(0);
      expect(result.tokens).toHaveLength(1);
      expect(result.tokens[0]!.tokenType).toBe(UrlPath);
      expect(result.tokens[0]!.image).toBe('github.com/acme/repo/path@^1.0.0');
    });

    it('should lex a URL path with branch name version suffix', () => {
      const result = tokenize('github.com/acme/repo/path@main');
      expect(result.errors).toHaveLength(0);
      expect(result.tokens).toHaveLength(1);
      expect(result.tokens[0]!.tokenType).toBe(UrlPath);
      expect(result.tokens[0]!.image).toBe('github.com/acme/repo/path@main');
    });

    it('should lex a URL path with a scope segment and a version suffix', () => {
      const result = tokenize('github.com/acme/repo/@org/base@1.2.0');
      expect(result.errors).toHaveLength(0);
      expect(result.tokens).toHaveLength(1);
      expect(result.tokens[0]!.tokenType).toBe(UrlPath);
      expect(result.tokens[0]!.image).toBe('github.com/acme/repo/@org/base@1.2.0');
    });

    it('should lex a URL path with a scope segment and a semver range', () => {
      const result = tokenize('github.com/acme/repo/@org/base@^1.0.0');
      expect(result.errors).toHaveLength(0);
      expect(result.tokens).toHaveLength(1);
      expect(result.tokens[0]!.image).toBe('github.com/acme/repo/@org/base@^1.0.0');
    });

    it('should not match a plain identifier without a dot', () => {
      const result = tokenize('somepackage');
      expect(result.errors).toHaveLength(0);
      expect(result.tokens).toHaveLength(1);
      expect(result.tokens[0]!.tokenType).toBe(Identifier);
    });

    it('should lex a URL path in a @use declaration context', () => {
      const result = tokenize('@use github.com/acme/repo/standards/security');
      expect(result.errors).toHaveLength(0);
      expect(result.tokens).toHaveLength(3);
      expect(result.tokens[0]!.tokenType).toBe(At);
      expect(result.tokens[1]!.tokenType).toBe(Use);
      expect(result.tokens[2]!.tokenType).toBe(UrlPath);
    });
  });

  describe('UrlPath token with a subdomain host', () => {
    it.each([
      'git.example.com/team/standards/security',
      'a.b.c.example.co.uk/team/repo',
      'git-01.3m.example.com/team/repo@^1.0.0',
    ])('should lex %s as one token', (path) => {
      const result = tokenize(`@use ${path}`);

      expect(result.errors).toHaveLength(0);
      expect(result.tokens.map((token) => token.tokenType)).toEqual([At, Use, UrlPath]);
      expect(result.tokens[2]!.image).toBe(path);
    });

    it.each([
      '1.2.3/x',
      'v1.2.3/x',
      'host.example.123/x',
      'git.example.com:8443/team/repo',
      'git..example.com',
    ])('should not lex %s as one URL path', (text) => {
      const [first] = tokenize(text).tokens;

      expect(first?.tokenType === UrlPath && first.image === text).toBe(false);
    });

    it.each([
      ['labels without a slash', 'a.'.repeat(20000)],
      ['labels with digits', '1a.'.repeat(20000)],
      ['one long label', `${'a'.repeat(60000)}.`],
      ['hyphen labels', 'a-.'.repeat(20000)],
    ])('should stay fast on %s', (_name, text) => {
      const start = performance.now();

      tokenize(text);

      expect(performance.now() - start).toBeLessThan(5000);
    });
  });

  describe('PathReference extended versions', () => {
    it('should lex @acme/security@^1.0.0 as a PathReference', () => {
      const result = tokenize('@acme/security@^1.0.0');
      expect(result.errors).toHaveLength(0);
      expect(result.tokens).toHaveLength(1);
      expect(result.tokens[0]!.tokenType).toBe(PathReference);
      expect(result.tokens[0]!.image).toBe('@acme/security@^1.0.0');
    });

    it('should lex @acme/security@main as a PathReference', () => {
      const result = tokenize('@acme/security@main');
      expect(result.errors).toHaveLength(0);
      expect(result.tokens).toHaveLength(1);
      expect(result.tokens[0]!.tokenType).toBe(PathReference);
      expect(result.tokens[0]!.image).toBe('@acme/security@main');
    });

    it('should lex @acme/security@~2.0.0 as a PathReference', () => {
      const result = tokenize('@acme/security@~2.0.0');
      expect(result.errors).toHaveLength(0);
      expect(result.tokens).toHaveLength(1);
      expect(result.tokens[0]!.tokenType).toBe(PathReference);
      expect(result.tokens[0]!.image).toBe('@acme/security@~2.0.0');
    });
  });

  describe('paths with dots', () => {
    it('should tokenize relative path with .md extension', () => {
      const result = tokenize('./skills/frontend-design.md');
      expect(result.errors).toHaveLength(0);
      expect(result.tokens).toHaveLength(1);
      expect(result.tokens[0]!.tokenType).toBe(RelativePath);
      expect(result.tokens[0]!.image).toBe('./skills/frontend-design.md');
    });

    it('should tokenize parent relative path with .md extension', () => {
      const result = tokenize('../shared/security-scan.md');
      expect(result.errors).toHaveLength(0);
      expect(result.tokens).toHaveLength(1);
      expect(result.tokens[0]!.tokenType).toBe(RelativePath);
      expect(result.tokens[0]!.image).toBe('../shared/security-scan.md');
    });

    it('should tokenize path reference with .md extension', () => {
      const result = tokenize('@org/skills/frontend-design.md');
      expect(result.errors).toHaveLength(0);
      expect(result.tokens).toHaveLength(1);
      expect(result.tokens[0]!.tokenType).toBe(PathReference);
      expect(result.tokens[0]!.image).toBe('@org/skills/frontend-design.md');
    });

    it('should tokenize path reference with .md extension and version suffix', () => {
      const result = tokenize('@org/skills/frontend-design.md@2.1.0');
      expect(result.errors).toHaveLength(0);
      expect(result.tokens).toHaveLength(1);
      expect(result.tokens[0]!.tokenType).toBe(PathReference);
      expect(result.tokens[0]!.image).toBe('@org/skills/frontend-design.md@2.1.0');
    });

    it('should tokenize relative path with mid-segment dots', () => {
      const result = tokenize('./some.dir/file.prs');
      expect(result.errors).toHaveLength(0);
      expect(result.tokens).toHaveLength(1);
      expect(result.tokens[0]!.tokenType).toBe(RelativePath);
      expect(result.tokens[0]!.image).toBe('./some.dir/file.prs');
    });

    it('should still tokenize relative paths without dots (regression)', () => {
      const result = tokenize('./local/file');
      expect(result.errors).toHaveLength(0);
      expect(result.tokens).toHaveLength(1);
      expect(result.tokens[0]!.tokenType).toBe(RelativePath);
      expect(result.tokens[0]!.image).toBe('./local/file');
    });

    it('should still tokenize path references without dots (regression)', () => {
      const result = tokenize('@core/guards/compliance');
      expect(result.errors).toHaveLength(0);
      expect(result.tokens).toHaveLength(1);
      expect(result.tokens[0]!.tokenType).toBe(PathReference);
      expect(result.tokens[0]!.image).toBe('@core/guards/compliance');
    });
  });

  describe('identifiers', () => {
    it('should tokenize simple identifiers', () => {
      const result = tokenize('myVariable');
      expect(result.tokens).toHaveLength(1);
      expect(result.tokens[0]!.tokenType).toBe(Identifier);
      expect(result.tokens[0]!.image).toBe('myVariable');
    });

    it('should tokenize identifiers starting with underscore', () => {
      const result = tokenize('_private');
      expect(result.tokens).toHaveLength(1);
      expect(result.tokens[0]!.tokenType).toBe(Identifier);
    });

    it('should tokenize identifiers with dashes', () => {
      const result = tokenize('my-variable');
      expect(result.tokens).toHaveLength(1);
      expect(result.tokens[0]!.tokenType).toBe(Identifier);
      expect(result.tokens[0]!.image).toBe('my-variable');
    });
  });

  describe('complex expressions', () => {
    it('should tokenize a meta block declaration', () => {
      const result = tokenize('@meta { id: "test" }');
      expect(result.tokens).toHaveLength(7);
      expect(result.tokens[0]!.tokenType).toBe(At);
      expect(result.tokens[1]!.tokenType).toBe(Meta);
      expect(result.tokens[2]!.tokenType).toBe(LBrace);
      expect(result.tokens[3]!.tokenType).toBe(Identifier);
      expect(result.tokens[4]!.tokenType).toBe(Colon);
      expect(result.tokens[5]!.tokenType).toBe(StringLiteral);
      expect(result.tokens[6]!.tokenType).toBe(RBrace);
    });

    it('should tokenize an array', () => {
      const result = tokenize('[1, 2, 3]');
      expect(result.tokens).toHaveLength(7);
      expect(result.tokens[0]!.tokenType).toBe(LBracket);
      expect(result.tokens[1]!.tokenType).toBe(NumberLiteral);
      expect(result.tokens[2]!.tokenType).toBe(Comma);
      expect(result.tokens[6]!.tokenType).toBe(RBracket);
    });

    it('should tokenize range type', () => {
      const result = tokenize('range(1..10)');
      expect(result.tokens).toHaveLength(6);
      expect(result.tokens[0]!.tokenType).toBe(Range);
      expect(result.tokens[1]!.tokenType).toBe(LParen);
      expect(result.tokens[2]!.tokenType).toBe(NumberLiteral);
      expect(result.tokens[3]!.tokenType).toBe(DotDot);
      expect(result.tokens[4]!.tokenType).toBe(NumberLiteral);
      expect(result.tokens[5]!.tokenType).toBe(RParen);
    });
  });

  describe('position tracking', () => {
    it('should track token positions', () => {
      const result = tokenize('meta\nidentity');
      expect(result.tokens).toHaveLength(2);
      expect(result.tokens[0]!.startLine).toBe(1);
      expect(result.tokens[0]!.startColumn).toBe(1);
      expect(result.tokens[1]!.startLine).toBe(2);
      expect(result.tokens[1]!.startColumn).toBe(1);
    });
  });

  describe('error handling', () => {
    it('should report lexer errors for invalid characters', () => {
      const result = tokenize('`invalid`');
      expect(result.errors.length).toBeGreaterThan(0);
    });
  });
});
