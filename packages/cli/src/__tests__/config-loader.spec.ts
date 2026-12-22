import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import {
  loadConfig,
  findConfigFile,
  CONFIG_FILES,
  loadEffectiveConfig,
  interpolateEnvVars,
} from '../config/loader.js';

// Mock fs modules
vi.mock('node:fs', () => ({
  existsSync: vi.fn(),
}));

vi.mock('node:fs/promises', () => ({
  readFile: vi.fn(),
  writeFile: vi.fn(),
  mkdir: vi.fn(),
  rm: vi.fn(),
}));

vi.mock('../config/user-config.js', () => ({
  loadUserAndSystemConfig: vi.fn().mockResolvedValue({ version: '1' }),
}));

vi.mock('../config/env-config.js', () => ({
  loadEnvOverrides: vi.fn().mockReturnValue({}),
}));

describe('config/loader', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  describe('CONFIG_FILES', () => {
    it('should export expected config file names', () => {
      expect(CONFIG_FILES).toContain('promptscript.yaml');
      expect(CONFIG_FILES).toContain('promptscript.yml');
      expect(CONFIG_FILES).toContain('.promptscriptrc.yaml');
      expect(CONFIG_FILES).toContain('.promptscriptrc.yml');
    });
  });

  describe('findConfigFile', () => {
    it('should return first matching config file', () => {
      vi.mocked(existsSync)
        .mockReturnValueOnce(false) // promptscript.yaml
        .mockReturnValueOnce(true); // promptscript.yml

      const result = findConfigFile();

      expect(result).toBe('promptscript.yml');
      expect(existsSync).toHaveBeenCalledTimes(2);
    });

    it('should return null when no config file exists', () => {
      vi.mocked(existsSync).mockReturnValue(false);

      const result = findConfigFile();

      expect(result).toBeNull();
      expect(existsSync).toHaveBeenCalledTimes(CONFIG_FILES.length);
    });

    it('should return first file when it exists', () => {
      vi.mocked(existsSync).mockReturnValueOnce(true);

      const result = findConfigFile();

      expect(result).toBe('promptscript.yaml');
      expect(existsSync).toHaveBeenCalledTimes(1);
    });

    it('should use custom path when provided', () => {
      vi.mocked(existsSync).mockReturnValueOnce(true);

      const result = findConfigFile('/custom/config.yaml');

      expect(result).toBe('/custom/config.yaml');
      expect(existsSync).toHaveBeenCalledWith('/custom/config.yaml');
    });

    it('should return null when custom path does not exist', () => {
      vi.mocked(existsSync).mockReturnValueOnce(false);

      const result = findConfigFile('/custom/missing.yaml');

      expect(result).toBeNull();
    });

    it('should check PROMPTSCRIPT_CONFIG environment variable', () => {
      process.env['PROMPTSCRIPT_CONFIG'] = '/env/config.yaml';
      vi.mocked(existsSync).mockReturnValueOnce(true);

      const result = findConfigFile();

      expect(result).toBe('/env/config.yaml');
      expect(existsSync).toHaveBeenCalledWith('/env/config.yaml');
    });

    it('should fall back to default files when env config does not exist', () => {
      process.env['PROMPTSCRIPT_CONFIG'] = '/env/missing.yaml';
      vi.mocked(existsSync)
        .mockReturnValueOnce(false) // env config
        .mockReturnValueOnce(true); // promptscript.yaml

      const result = findConfigFile();

      expect(result).toBe('promptscript.yaml');
    });
  });

  describe('loadConfig', () => {
    it('should throw error when no config file found', async () => {
      vi.mocked(existsSync).mockReturnValue(false);

      await expect(loadConfig()).rejects.toThrow(
        'No PromptScript configuration found. Run: prs init'
      );
    });

    it('should parse valid YAML config', async () => {
      vi.mocked(existsSync).mockReturnValueOnce(true);
      vi.mocked(readFile).mockResolvedValueOnce(`
id: test-project
syntax: "1.1.0"
targets:
  - github
  - claude
registry:
  path: "./registry"
`);

      const config = await loadConfig();

      expect(config.id).toBe('test-project');
      expect(config.syntax).toBe('1.1.0');
      expect(config.targets).toEqual(['github', 'claude']);
      expect(config.registry?.path).toBe('./registry');
    });

    it('should throw error for invalid YAML', async () => {
      vi.mocked(existsSync).mockReturnValueOnce(true);
      vi.mocked(readFile).mockResolvedValueOnce(`
invalid yaml:
  - [unclosed bracket
`);

      await expect(loadConfig()).rejects.toThrow(/Failed to parse/);
    });

    it('should throw specific error when custom path not found', async () => {
      vi.mocked(existsSync).mockReturnValue(false);

      await expect(loadConfig('/custom/config.yaml')).rejects.toThrow(
        'Configuration file not found: /custom/config.yaml'
      );
    });

    it('should interpolate environment variables in config', async () => {
      process.env['TEST_PROJECT_ID'] = 'my-project-from-env';
      vi.mocked(existsSync).mockReturnValueOnce(true);
      vi.mocked(readFile).mockResolvedValueOnce(`
id: "\${TEST_PROJECT_ID}"
syntax: "1.0.0"
`);

      const config = await loadConfig();

      expect(config.id).toBe('my-project-from-env');
    });

    it('should use default value for missing environment variable', async () => {
      delete process.env['MISSING_VAR'];
      vi.mocked(existsSync).mockReturnValueOnce(true);
      vi.mocked(readFile).mockResolvedValueOnce(`
id: "\${MISSING_VAR:-default-id}"
syntax: "1.0.0"
`);

      const config = await loadConfig();

      expect(config.id).toBe('default-id');
    });

    it('should warn and use empty string for missing env var without default', async () => {
      delete process.env['MISSING_VAR'];
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      vi.mocked(existsSync).mockReturnValueOnce(true);
      vi.mocked(readFile).mockResolvedValueOnce(`
id: "\${MISSING_VAR}"
syntax: "1.0.0"
`);

      const config = await loadConfig();

      expect(config.id).toBe('');
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining("Environment variable 'MISSING_VAR' is not set")
      );
      warnSpy.mockRestore();
    });
  });

  describe('environment values in parsed YAML', () => {
    it('should not let a variable value add keys to the config', async () => {
      process.env['INJECTED'] = 'x\n  admin: true';
      vi.mocked(existsSync).mockReturnValue(true);
      vi.mocked(readFile).mockResolvedValue('project:\n  team: ${INJECTED}\n');

      const config = await loadConfig();

      expect(config).toMatchObject({ project: { team: 'x\n  admin: true' } });
      expect(config).not.toHaveProperty('project.admin');
    });

    it('should replace a variable inside a flow list', async () => {
      process.env['TARGET'] = 'claude';
      vi.mocked(existsSync).mockReturnValue(true);
      vi.mocked(readFile).mockResolvedValue('targets: [${TARGET}]\n');

      const config = await loadConfig();

      expect(config.targets).toEqual(['claude']);
    });
  });

  describe('interpolateEnvVars', () => {
    it('should leave incomplete expressions unchanged', () => {
      const text = 'prefix ${MISSING:-unterminated';

      expect(interpolateEnvVars(text)).toBe(text);
    });

    it('should interpolate multiple variables without regex backtracking', () => {
      process.env['FIRST_VAR'] = 'first';
      delete process.env['SECOND_VAR'];

      expect(interpolateEnvVars('${FIRST_VAR}:${SECOND_VAR:-second}')).toBe('first:second');
    });

    it.each(['${MISSING_VAR', '${1MISSING_VAR}', '${MISSING_VAR:invalid}'])(
      'should leave invalid expressions unchanged: %s',
      (text) => {
        expect(interpolateEnvVars(text)).toBe(text);
      }
    );

    it('should preserve nested-looking default text', () => {
      expect(interpolateEnvVars('${MISSING_VAR:-a${OTHER_VAR}}')).toBe('a${OTHER_VAR}');
    });
  });

  describe('loadEffectiveConfig', () => {
    it('should merge user config, project config, env overrides, and CLI flags', async () => {
      const { loadUserAndSystemConfig } = await import('../config/user-config.js');
      const { loadEnvOverrides } = await import('../config/env-config.js');

      vi.mocked(loadUserAndSystemConfig).mockResolvedValue({
        version: '1',
        registry: { git: { url: 'https://github.com/user/reg.git' } },
      });

      vi.mocked(loadEnvOverrides).mockReturnValue({
        registry: { cache: { enabled: true } },
      });

      vi.mocked(existsSync).mockReturnValueOnce(true);
      vi.mocked(readFile).mockResolvedValueOnce(`
id: test-project
syntax: "1.0.0"
targets:
  - github
`);

      const result = await loadEffectiveConfig(undefined, {
        targets: ['claude'],
      });

      expect(result.id).toBe('test-project');
      expect(result.targets).toEqual(['claude']);
      expect(result.registry?.git?.url).toBe('https://github.com/user/reg.git');
      expect(result.registry?.cache?.enabled).toBe(true);
    });
  });
});
