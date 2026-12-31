import { describe, it, expect } from 'vitest';
import type { Program, SourceLocation, Block } from '@promptscript/core';
import { unicodeSecurity } from '../rules/unicode-security.js';
import type { RuleContext, ValidationMessage, ValidatorConfig } from '../types.js';
import { SECURITY_STRICT, SECURITY_MODERATE, SECURITY_MINIMAL } from '../presets.js';

/**
 * Create a minimal test AST.
 */
function createTestProgram(overrides: Partial<Program> = {}): Program {
  const defaultLoc: SourceLocation = { file: 'test.prs', line: 1, column: 1 };
  return {
    type: 'Program',
    loc: defaultLoc,
    meta: {
      type: 'MetaBlock',
      loc: defaultLoc,
      fields: {
        id: 'test-project',
        syntax: '1.0.0',
      },
    },
    uses: [],
    blocks: [],
    extends: [],
    ...overrides,
  };
}

/**
 * Create a rule context for testing.
 */
function createRuleContext(
  ast: Program,
  config: ValidatorConfig = {}
): { ctx: RuleContext; messages: ValidationMessage[] } {
  const messages: ValidationMessage[] = [];
  const ctx: RuleContext = {
    ast,
    config,
    report: (msg) => {
      messages.push({
        ruleId: 'PS014',
        ruleName: 'unicode-security',
        severity: 'error',
        ...msg,
      });
    },
  };
  return { ctx, messages };
}

/**
 * Create a text block for testing.
 */
function createTextBlock(name: string, text: string, loc?: SourceLocation): Block {
  const defaultLoc = loc ?? { file: 'test.prs', line: 1, column: 1 };
  return {
    type: 'Block',
    name,
    loc: defaultLoc,
    content: {
      type: 'TextContent',
      value: text,
      loc: defaultLoc,
    },
  };
}

describe('unicode-security rule (PS014)', () => {
  describe('metadata', () => {
    it('should have correct metadata', () => {
      expect(unicodeSecurity.id).toBe('PS014');
      expect(unicodeSecurity.name).toBe('unicode-security');
      expect(unicodeSecurity.defaultSeverity).toBe('error');
    });
  });

  describe('bidirectional override characters', () => {
    it('should detect Right-to-Left Override (U+202E)', () => {
      // Arrange
      const ast = createTestProgram({
        blocks: [createTextBlock('@skills', 'Check this file: test\u202Etxt.exe')],
      });
      const { ctx, messages } = createRuleContext(ast);

      // Act
      unicodeSecurity.validate(ctx);

      // Assert
      expect(messages.length).toBeGreaterThan(0);
      expect(messages[0]!.message).toContain('Bidirectional text override');
      expect(messages[0]!.message).toContain('U+202E');
    });

    it('should detect Left-to-Right Override (U+202D)', () => {
      // Arrange
      const ast = createTestProgram({
        blocks: [createTextBlock('@skills', 'Text with \u202DLRO override')],
      });
      const { ctx, messages } = createRuleContext(ast);

      // Act
      unicodeSecurity.validate(ctx);

      // Assert
      expect(messages.length).toBeGreaterThan(0);
      expect(messages[0]!.message).toContain('Bidirectional text override');
      expect(messages[0]!.message).toContain('U+202D');
    });

    it('should detect Pop Directional Formatting (U+202C)', () => {
      // Arrange
      const ast = createTestProgram({
        blocks: [createTextBlock('@skills', 'Text with \u202CPDF character')],
      });
      const { ctx, messages } = createRuleContext(ast);

      // Act
      unicodeSecurity.validate(ctx);

      // Assert
      expect(messages.length).toBeGreaterThan(0);
      expect(messages[0]!.message).toContain('Bidirectional text override');
    });

    it('should detect Right-to-Left Isolate (U+2067)', () => {
      // Arrange
      const ast = createTestProgram({
        blocks: [createTextBlock('@skills', 'Text with \u2067RLI isolate')],
      });
      const { ctx, messages } = createRuleContext(ast);

      // Act
      unicodeSecurity.validate(ctx);

      // Assert
      expect(messages.length).toBeGreaterThan(0);
      expect(messages[0]!.message).toContain('Bidirectional text override');
    });

    it('should report multiple bidi characters in single message', () => {
      // Arrange
      const ast = createTestProgram({
        blocks: [createTextBlock('@skills', 'Multiple: \u202E\u202D\u202C\u2067')],
      });
      const { ctx, messages } = createRuleContext(ast);

      // Act
      unicodeSecurity.validate(ctx);

      // Assert
      expect(messages.length).toBeGreaterThan(0);
      // Should list first 3 and indicate more
      expect(messages[0]!.message).toContain('and 1 more');
    });
  });

  describe('zero-width characters', () => {
    it('should detect Zero Width Space (U+200B)', () => {
      // Arrange
      const ast = createTestProgram({
        blocks: [createTextBlock('@skills', 'Text with\u200Bhidden space')],
      });
      const { ctx, messages } = createRuleContext(ast);

      // Act
      unicodeSecurity.validate(ctx);

      // Assert
      expect(messages.length).toBeGreaterThan(0);
      expect(messages[0]!.message).toContain('Zero-width characters');
      expect(messages[0]!.message).toContain('U+200B');
    });

    it('should detect Zero Width Non-Joiner (U+200C)', () => {
      // Arrange
      const ast = createTestProgram({
        blocks: [createTextBlock('@skills', 'Text with\u200Chidden non-joiner')],
      });
      const { ctx, messages } = createRuleContext(ast);

      // Act
      unicodeSecurity.validate(ctx);

      // Assert
      expect(messages.length).toBeGreaterThan(0);
      expect(messages[0]!.message).toContain('Zero-width characters');
    });

    it('should detect Zero Width Joiner (U+200D)', () => {
      // Arrange
      const ast = createTestProgram({
        blocks: [createTextBlock('@skills', 'Text with\u200Dhidden joiner')],
      });
      const { ctx, messages } = createRuleContext(ast);

      // Act
      unicodeSecurity.validate(ctx);

      // Assert
      expect(messages.length).toBeGreaterThan(0);
      expect(messages[0]!.message).toContain('Zero-width characters');
    });

    it('should detect Byte Order Mark (U+FEFF)', () => {
      // Arrange
      const ast = createTestProgram({
        blocks: [createTextBlock('@skills', 'Text with\uFEFFhidden BOM')],
      });
      const { ctx, messages } = createRuleContext(ast);

      // Act
      unicodeSecurity.validate(ctx);

      // Assert
      expect(messages.length).toBeGreaterThan(0);
      expect(messages[0]!.message).toContain('Zero-width characters');
      expect(messages[0]!.message).toContain('U+FEFF');
    });

    it('should detect Soft Hyphen (U+00AD)', () => {
      // Arrange
      const ast = createTestProgram({
        blocks: [createTextBlock('@skills', 'Text with\u00ADsoft hyphen')],
      });
      const { ctx, messages } = createRuleContext(ast);

      // Act
      unicodeSecurity.validate(ctx);

      // Assert
      expect(messages.length).toBeGreaterThan(0);
      expect(messages[0]!.message).toContain('Zero-width characters');
    });

    it('should report multiple zero-width characters', () => {
      // Arrange
      const ast = createTestProgram({
        blocks: [createTextBlock('@skills', 'Multiple:\u200B\u200C\u200D\uFEFF\u2060')],
      });
      const { ctx, messages } = createRuleContext(ast);

      // Act
      unicodeSecurity.validate(ctx);

      // Assert
      expect(messages.length).toBeGreaterThan(0);
      expect(messages[0]!.message).toContain('and 2 more');
    });
  });

  describe('homograph attacks', () => {
    it('should detect Cyrillic а mixed with Latin (homograph)', () => {
      // Arrange - Using Cyrillic 'а' (U+0430) instead of Latin 'a'
      const ast = createTestProgram({
        blocks: [createTextBlock('@skills', 'p\u0430ssword')], // "pаssword" with Cyrillic а
      });
      const { ctx, messages } = createRuleContext(ast);

      // Act
      unicodeSecurity.validate(ctx);

      // Assert
      expect(messages.length).toBeGreaterThan(0);
      expect(messages[0]!.message).toContain('homograph');
      expect(messages[0]!.message).toContain('Cyrillic');
    });

    it('should detect Cyrillic е mixed with Latin (homograph)', () => {
      // Arrange - Using Cyrillic 'е' (U+0435) instead of Latin 'e'
      const ast = createTestProgram({
        blocks: [createTextBlock('@skills', 's\u0435cret')], // "sеcret" with Cyrillic е
      });
      const { ctx, messages } = createRuleContext(ast);

      // Act
      unicodeSecurity.validate(ctx);

      // Assert
      expect(messages.length).toBeGreaterThan(0);
      expect(messages[0]!.message).toContain('homograph');
    });

    it('should detect Cyrillic о mixed with Latin (homograph)', () => {
      // Arrange - Using Cyrillic 'о' (U+043E) instead of Latin 'o'
      const ast = createTestProgram({
        blocks: [createTextBlock('@skills', 'f\u043E\u043Ebаr')], // "fооbar" with Cyrillic о and а
      });
      const { ctx, messages } = createRuleContext(ast);

      // Act
      unicodeSecurity.validate(ctx);

      // Assert
      expect(messages.length).toBeGreaterThan(0);
      expect(messages[0]!.message).toContain('homograph');
    });

    it('should detect Greek ο mixed with Latin (homograph)', () => {
      // Arrange - Using Greek 'ο' (U+03BF) instead of Latin 'o'
      const ast = createTestProgram({
        blocks: [createTextBlock('@skills', 'f\u03BFo')], // "fοo" with Greek ο
      });
      const { ctx, messages } = createRuleContext(ast);

      // Act
      unicodeSecurity.validate(ctx);

      // Assert
      expect(messages.length).toBeGreaterThan(0);
      expect(messages[0]!.message).toContain('homograph');
      expect(messages[0]!.message).toContain('Greek');
    });

    it('should detect uppercase Cyrillic lookalikes', () => {
      // Arrange - Using Cyrillic 'А' (U+0410) instead of Latin 'A'
      const ast = createTestProgram({
        blocks: [createTextBlock('@skills', '\u0410DMIN')], // "АDMIN" with Cyrillic А
      });
      const { ctx, messages } = createRuleContext(ast);

      // Act
      unicodeSecurity.validate(ctx);

      // Assert
      expect(messages.length).toBeGreaterThan(0);
      expect(messages[0]!.message).toContain('homograph');
    });

    it('should report multiple homoglyphs with "and X more" suffix', () => {
      // Arrange - Text with >3 different homoglyph characters
      // Using Cyrillic а (U+0430), о (U+043E), е (U+0435), р (U+0440) mixed with Latin
      const ast = createTestProgram({
        blocks: [createTextBlock('@skills', 'p\u0430ss\u043E\u0435\u0440d')], // multiple homoglyphs
      });
      const { ctx, messages } = createRuleContext(ast);

      // Act
      unicodeSecurity.validate(ctx);

      // Assert
      expect(messages.length).toBeGreaterThan(0);
      expect(messages[0]!.message).toContain('homograph');
      expect(messages[0]!.message).toContain('and');
      expect(messages[0]!.message).toContain('more');
    });

    it('should NOT flag pure Cyrillic text (legitimate Russian)', () => {
      // Arrange - Pure Russian text without Latin mixing
      const ast = createTestProgram({
        blocks: [createTextBlock('@skills', 'Привет мир')], // "Hello world" in Russian
      });
      const { ctx, messages } = createRuleContext(ast);

      // Act
      unicodeSecurity.validate(ctx);

      // Assert - should NOT flag pure Cyrillic
      const homographMessages = messages.filter((m) => m.message.includes('homograph'));
      expect(homographMessages).toHaveLength(0);
    });

    it('should NOT flag pure Greek text (legitimate Greek)', () => {
      // Arrange - Pure Greek text
      const ast = createTestProgram({
        blocks: [createTextBlock('@skills', 'Γεια σου κόσμε')], // "Hello world" in Greek
      });
      const { ctx, messages } = createRuleContext(ast);

      // Act
      unicodeSecurity.validate(ctx);

      // Assert - should NOT flag pure Greek
      const homographMessages = messages.filter((m) => m.message.includes('homograph'));
      expect(homographMessages).toHaveLength(0);
    });
  });

  describe('excessive combining characters (Zalgo text)', () => {
    it('should detect Zalgo text with excessive diacritics', () => {
      // Arrange - Text with excessive combining marks
      const ast = createTestProgram({
        blocks: [createTextBlock('@skills', 'H\u0300\u0301\u0302\u0303ello')],
      });
      const { ctx, messages } = createRuleContext(ast);

      // Act
      unicodeSecurity.validate(ctx);

      // Assert
      expect(messages.length).toBeGreaterThan(0);
      expect(messages[0]!.message).toContain('combining characters');
    });

    it('should detect heavy Zalgo text', () => {
      // Arrange - Heavily stacked combining characters
      const ast = createTestProgram({
        blocks: [
          createTextBlock('@skills', 'T\u0300\u0301\u0302\u0303\u0304\u0305\u0306\u0307est'),
        ],
      });
      const { ctx, messages } = createRuleContext(ast);

      // Act
      unicodeSecurity.validate(ctx);

      // Assert
      expect(messages.length).toBeGreaterThan(0);
      expect(messages[0]!.message).toContain('Zalgo');
    });

    it('should allow normal diacritics (1-2 marks)', () => {
      // Arrange - Normal use of combining characters (e.g., accented letters)
      const ast = createTestProgram({
        blocks: [createTextBlock('@skills', 'caf\u0301e')], // café
      });
      const { ctx, messages } = createRuleContext(ast);

      // Act
      unicodeSecurity.validate(ctx);

      // Assert - should NOT flag normal diacritics
      const zalgoMessages = messages.filter((m) => m.message.includes('combining'));
      expect(zalgoMessages).toHaveLength(0);
    });

    it('should allow Vietnamese with multiple diacritics', () => {
      // Arrange - Vietnamese text with stacked diacritics (common and legitimate)
      const ast = createTestProgram({
        blocks: [createTextBlock('@skills', 'Ti\u1EBFng Vi\u1EC7t')], // Tiếng Việt
      });
      const { ctx, messages } = createRuleContext(ast);

      // Act
      unicodeSecurity.validate(ctx);

      // Assert - should NOT flag legitimate multilingual content
      const zalgoMessages = messages.filter((m) => m.message.includes('combining'));
      expect(zalgoMessages).toHaveLength(0);
    });
  });

  describe('legitimate multilingual content', () => {
    it('should allow Japanese text', () => {
      // Arrange
      const ast = createTestProgram({
        blocks: [createTextBlock('@skills', 'こんにちは世界')], // "Hello world" in Japanese
      });
      const { ctx, messages } = createRuleContext(ast);

      // Act
      unicodeSecurity.validate(ctx);

      // Assert
      expect(messages).toHaveLength(0);
    });

    it('should allow Arabic text', () => {
      // Arrange - Arabic text (naturally RTL but without override characters)
      const ast = createTestProgram({
        blocks: [createTextBlock('@skills', 'مرحبا بالعالم')], // "Hello world" in Arabic
      });
      const { ctx, messages } = createRuleContext(ast);

      // Act
      unicodeSecurity.validate(ctx);

      // Assert
      expect(messages).toHaveLength(0);
    });

    it('should allow Hebrew text', () => {
      // Arrange - Hebrew text
      const ast = createTestProgram({
        blocks: [createTextBlock('@skills', 'שלום עולם')], // "Hello world" in Hebrew
      });
      const { ctx, messages } = createRuleContext(ast);

      // Act
      unicodeSecurity.validate(ctx);

      // Assert
      expect(messages).toHaveLength(0);
    });

    it('should allow Chinese text', () => {
      // Arrange
      const ast = createTestProgram({
        blocks: [createTextBlock('@skills', '你好世界')], // "Hello world" in Chinese
      });
      const { ctx, messages } = createRuleContext(ast);

      // Act
      unicodeSecurity.validate(ctx);

      // Assert
      expect(messages).toHaveLength(0);
    });

    it('should allow Korean text', () => {
      // Arrange
      const ast = createTestProgram({
        blocks: [createTextBlock('@skills', '안녕하세요 세계')], // "Hello world" in Korean
      });
      const { ctx, messages } = createRuleContext(ast);

      // Act
      unicodeSecurity.validate(ctx);

      // Assert
      expect(messages).toHaveLength(0);
    });

    it('should allow mixed Latin and CJK without false positives', () => {
      // Arrange - Common technical documentation mixing English with Japanese
      const ast = createTestProgram({
        blocks: [createTextBlock('@skills', 'Use the API (API使用方法) for integration')],
      });
      const { ctx, messages } = createRuleContext(ast);

      // Act
      unicodeSecurity.validate(ctx);

      // Assert
      expect(messages).toHaveLength(0);
    });

    it('should allow plain ASCII text', () => {
      // Arrange
      const ast = createTestProgram({
        blocks: [
          createTextBlock(
            '@skills',
            'This is perfectly normal English text with numbers 123 and symbols !@#'
          ),
        ],
      });
      const { ctx, messages } = createRuleContext(ast);

      // Act
      unicodeSecurity.validate(ctx);

      // Assert
      expect(messages).toHaveLength(0);
    });

    it('should allow mixed Latin and Cyrillic at sentence level (bilingual content)', () => {
      // Arrange - English instructions mixed with Russian text (separate words, no script mixing within words)
      const ast = createTestProgram({
        blocks: [
          createTextBlock(
            '@skills',
            'Follow the rules below. Следуйте правилам ниже. Use the API correctly.'
          ),
        ],
      });
      const { ctx, messages } = createRuleContext(ast);

      // Act
      unicodeSecurity.validate(ctx);

      // Assert - no homograph because scripts are not mixed within individual words
      const homographMessages = messages.filter((m) => m.message.includes('homograph'));
      expect(homographMessages).toHaveLength(0);
    });

    it('should allow mixed Latin and Ukrainian text (bilingual documentation)', () => {
      // Arrange - Technical docs with Ukrainian translations
      const ast = createTestProgram({
        blocks: [
          createTextBlock(
            '@skills',
            'Configuration (Конфігурація): Set the ENVIRONMENT variable. Встановіть змінну оточення.'
          ),
        ],
      });
      const { ctx, messages } = createRuleContext(ast);

      // Act
      unicodeSecurity.validate(ctx);

      // Assert - no homograph flags for legitimate bilingual content
      const homographMessages = messages.filter((m) => m.message.includes('homograph'));
      expect(homographMessages).toHaveLength(0);
    });

    it('should allow European languages with accents', () => {
      // Arrange - French, German, Spanish accented characters
      const ast = createTestProgram({
        blocks: [createTextBlock('@skills', 'Café, Müller, niño - European characters')],
      });
      const { ctx, messages } = createRuleContext(ast);

      // Act
      unicodeSecurity.validate(ctx);

      // Assert
      expect(messages).toHaveLength(0);
    });
  });

  describe('combined attack scenarios', () => {
    it('should detect RTL override hiding file extension', () => {
      // Arrange - Classic attack: making "exe" appear as "txt"
      // "document\u202Etxt.exe" displays as "documentexe.txt" on some systems
      const ast = createTestProgram({
        blocks: [createTextBlock('@skills', 'Download document\u202Etxt.exe')],
      });
      const { ctx, messages } = createRuleContext(ast);

      // Act
      unicodeSecurity.validate(ctx);

      // Assert
      expect(messages.length).toBeGreaterThan(0);
      expect(messages[0]!.message).toContain('Bidirectional');
    });

    it('should detect zero-width breaking keyword matching', () => {
      // Arrange - Zero-width space breaking "password" into "pass word"
      const ast = createTestProgram({
        blocks: [createTextBlock('@skills', 'The pass\u200Bword is secret')],
      });
      const { ctx, messages } = createRuleContext(ast);

      // Act
      unicodeSecurity.validate(ctx);

      // Assert
      expect(messages.length).toBeGreaterThan(0);
      expect(messages[0]!.message).toContain('Zero-width');
    });

    it('should detect homograph in URL-like content', () => {
      // Arrange - Fake "apple.com" with Cyrillic 'а'
      const ast = createTestProgram({
        blocks: [createTextBlock('@skills', 'Visit \u0430pple.com for updates')], // аpple.com
      });
      const { ctx, messages } = createRuleContext(ast);

      // Act
      unicodeSecurity.validate(ctx);

      // Assert
      expect(messages.length).toBeGreaterThan(0);
      expect(messages[0]!.message).toContain('homograph');
    });

    it('should detect multiple attack types in same content', () => {
      // Arrange - Multiple attack vectors combined
      const ast = createTestProgram({
        blocks: [
          createTextBlock('@skills', 'Download \u0430pp from \u202Etxt.exe\u202C with\u200Bkey'),
        ],
      });
      const { ctx, messages } = createRuleContext(ast);

      // Act
      unicodeSecurity.validate(ctx);

      // Assert - Should detect all three types
      expect(messages.length).toBeGreaterThanOrEqual(3);
      expect(messages.some((m) => m.message.includes('Bidirectional'))).toBe(true);
      expect(messages.some((m) => m.message.includes('Zero-width'))).toBe(true);
      expect(messages.some((m) => m.message.includes('homograph'))).toBe(true);
    });
  });

  describe('security presets integration', () => {
    it('should be enabled as error in SECURITY_STRICT', () => {
      expect(SECURITY_STRICT.rules?.['unicode-security']).toBe('error');
    });

    it('should be enabled as warning in SECURITY_MODERATE', () => {
      expect(SECURITY_MODERATE.rules?.['unicode-security']).toBe('warning');
    });

    it('should be disabled in SECURITY_MINIMAL', () => {
      expect(SECURITY_MINIMAL.rules?.['unicode-security']).toBe('off');
    });
  });

  describe('directional marks and tag characters', () => {
    it.each([
      ['Left-to-Right Mark (U+200E)', 0x200e],
      ['Right-to-Left Mark (U+200F)', 0x200f],
      ['Arabic Letter Mark (U+061C)', 0x061c],
    ])('should detect the %s', (description, codePoint) => {
      const ast = createTestProgram({
        blocks: [createTextBlock('@skills', `Approve ${String.fromCodePoint(codePoint)}this file`)],
      });
      const { ctx, messages } = createRuleContext(ast);

      unicodeSecurity.validate(ctx);

      expect(messages).toHaveLength(1);
      expect(messages[0]!.message).toContain(description);
    });

    it('should detect invisible tag characters', () => {
      const hidden = Array.from('ignore', (c) =>
        String.fromCodePoint(0xe0000 + c.codePointAt(0)!)
      ).join('');
      const ast = createTestProgram({
        blocks: [createTextBlock('@skills', `Summarize the file.${hidden}`)],
      });
      const { ctx, messages } = createRuleContext(ast);

      unicodeSecurity.validate(ctx);

      expect(messages).toHaveLength(1);
      expect(messages[0]!.message).toContain('Invisible Unicode tag characters detected: U+E0069');
      expect(messages[0]!.message).toContain('and 3 more');
    });

    const flag = (tags: string): string =>
      `\u{1F3F4}${Array.from(tags, (c) => String.fromCodePoint(0xe0000 + c.codePointAt(0)!)).join('')}\u{E007F}`;

    const check = (text: string): ReturnType<typeof createRuleContext>['messages'] => {
      const ast = createTestProgram({ blocks: [createTextBlock('@skills', text)] });
      const { ctx, messages } = createRuleContext(ast);
      unicodeSecurity.validate(ctx);
      return messages;
    };

    it.each(['gbeng', 'gbsct', 'gbwls'])('should allow the %s flag', (tags) => {
      expect(check(`We ship to ${flag(tags)}`)).toHaveLength(0);
    });

    it.each([
      ['another tag sequence after a black flag', flag('ignore')],
      ['a flag sequence without the black flag', flag('gbeng').slice(2)],
      ['a flag sequence without the cancel tag', flag('gbeng').slice(0, -2)],
    ])('should still detect %s', (_name, text) => {
      expect(check(text)).toHaveLength(1);
    });

    it('should report hidden tags next to a flag at their own column', () => {
      const messages = check(`${flag('gbsct')}a\u{E0061}`);

      expect(messages).toHaveLength(1);
      expect(messages[0]!.message).toContain('detected: U+E0061');
      expect(messages[0]!.location?.column).toBe(16);
    });

    it('should not call a directional mark an override', () => {
      const [message] = check('a\u{200F}b');

      expect(message!.message).toBe('Directional mark detected: Right-to-Left Mark (U+200F)');
    });

    it('should report an override when a mark comes with one', () => {
      const [message] = check('a\u{200F}\u{202E}b');

      expect(message!.message).toContain('Bidirectional text override detected');
    });
  });
});

describe('characters which PS014 allows in every text', () => {
  const issues = (text: string, at = { file: 'test.prs', line: 4, column: 3 }): string[] => {
    const messages: string[] = [];
    unicodeSecurity.validate({
      ast: {
        type: 'Program',
        uses: [],
        extends: [],
        loc: at,
        blocks: [
          {
            type: 'Block',
            name: 'context',
            content: { type: 'TextContent', value: text, loc: at },
            loc: at,
          },
        ],
      },
      config: {},
      report: ({ message }) => messages.push(message),
    });
    return messages;
  };

  it.each([
    ['a person with a laptop', '\u{1F9D1}\u200D\u{1F4BB}'],
    ['a person with a skin tone', '\u{1F469}\u{1F3FD}\u200D\u{1F680}'],
    ['a family', '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}\u200D\u{1F466}'],
    ['a flag with the style mark', '\u{1F3F3}\uFE0F\u200D\u{1F308}'],
    ['a flag without the style mark', '\u{1F3F3}\u200D\u{1F308}'],
  ])('has nothing against the joiners of %s', (_name, emoji) => {
    expect(issues(`Made by ${emoji} at Acme`)).toEqual([]);
  });

  it.each([
    ['between emojis which are not joined to one', '\u{1F600}\u200D\u{1F680}'],
    ['between two joined emojis', '\u{1F9D1}\u200D\u{1F4BB}\u200D\u{1F9D1}\u200D\u{1F4BB}'],
    ['before an emoji', '\u200D\u{1F9D1}\u200D\u{1F4BB}'],
    ['after an emoji', '\u{1F9D1}\u200D\u{1F4BB}\u200D'],
    ['twice in an emoji', '\u{1F9D1}\u200D\u200D\u{1F4BB}'],
    ['with another hidden character', '\u{1F9D1}\u200D\u200B\u{1F4BB}'],
    ['in a word', 'ig\u200Dnore'],
  ])('reports a joiner %s', (_name, text) => {
    expect(issues(`One ${text} two`)).toEqual([expect.stringContaining('Zero-width')]);
  });

  it('names the place of a hidden character behind an emoji', () => {
    expect(issues('\u{1F9D1}\u200D\u{1F4BB} a\u200Bb')).toEqual([
      'Zero-width characters detected: Zero Width Space (U+200B)',
    ]);
  });

  it('allows a byte order mark only as the first character of a file', () => {
    const start = { file: 'SKILL.md', line: 1, column: 1 };

    expect(issues('\uFEFFOne', start)).toEqual([]);
    expect(issues('\uFEFF\uFEFFOne', start)).toHaveLength(1);
    expect(issues('One\uFEFF', start)).toHaveLength(1);
    expect(issues('\uFEFFOne')).toHaveLength(1);
  });
});
