import { execFileSync } from 'node:child_process';
import { win32 } from 'node:path';
import { absolutePathEnvironment } from '@promptscript/resolver';

const CLIPBOARD_COMMANDS: Record<string, [string, string[]][]> = {
  darwin: [['pbcopy', []]],
  linux: [
    ['xclip', ['-selection', 'clipboard']],
    ['xsel', ['--clipboard', '--input']],
  ],
  // Windows looks for a bare name in the working directory first
  win32: [
    [win32.join(process.env['SystemRoot'] || String.raw`C:\Windows`, 'System32', 'clip.exe'), []],
  ],
};

export function copyToClipboard(text: string): boolean {
  const commands = CLIPBOARD_COMMANDS[process.platform] ?? [];

  for (const [binary, args] of commands) {
    try {
      execFileSync(binary, args, {
        input: text,
        stdio: ['pipe', 'ignore', 'ignore'],
        env: absolutePathEnvironment(),
      });
      return true;
    } catch {
      // Try next command
    }
  }

  return false;
}
