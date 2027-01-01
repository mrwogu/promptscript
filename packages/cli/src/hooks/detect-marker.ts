import { readFile } from 'node:fs/promises';
import { isGeneratedByPromptScript } from '@promptscript/core';

export interface MarkerResult {
  isGenerated: boolean;
  source: string | null;
  target: string | null;
}

// The line of the header which names the source and the target
const HEADER_LINE = /^\uFEFF?(?:# promptscript-generated:|<!-- PromptScript )/;

// A file name can hold ` | target: `, so the last one names the target
const SOURCE_TARGET_RE = /\| source: (.+) \| target: ([^\s|]+)/;

export async function detectMarker(filePath: string): Promise<MarkerResult> {
  let content: string;
  try {
    content = await readFile(filePath, 'utf-8');
  } catch {
    return { isGenerated: false, source: null, target: null };
  }

  if (!isGeneratedByPromptScript(content)) {
    return { isGenerated: false, source: null, target: null };
  }

  const line = content.split('\n').find((candidate) => HEADER_LINE.test(candidate));
  const match = line === undefined ? null : SOURCE_TARGET_RE.exec(line);
  return {
    isGenerated: true,
    source: match?.[1] ?? null,
    target: match?.[2] ?? null,
  };
}
