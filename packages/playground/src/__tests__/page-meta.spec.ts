import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TARGET_DEFINITIONS, isPromptTarget } from '@promptscript/core';
import config from '../../vite.config.js';

interface HtmlPlugin {
  name: string;
  transformIndexHtml: (html: string) => string;
}

async function buildPage(): Promise<Document> {
  const { plugins } = await config({ command: 'build', mode: 'production' });
  const plugin = (plugins?.flat() as HtmlPlugin[]).find((p) => p.name === 'page-meta')!;
  const html = readFileSync(join(__dirname, '../../index.html'), 'utf-8');
  return new DOMParser().parseFromString(plugin.transformIndexHtml(html), 'text/html');
}

describe('playground page meta', () => {
  const agents = Object.keys(TARGET_DEFINITIONS).filter((name) => !isPromptTarget(name)).length;
  const meta = (page: Document, key: string) =>
    page.querySelector(`meta[property="${key}"], meta[name="${key}"]`)?.getAttribute('content');

  it('counts the coding agents of the catalog', async () => {
    const page = await buildPage();

    for (const key of ['og:description', 'twitter:description']) {
      expect(meta(page, key)).toContain(`for ${agents} AI coding agents`);
    }
  });

  it('has the image of the large card and a canonical address', async () => {
    const page = await buildPage();
    const image = 'https://getpromptscript.dev/assets/images/og-image.png';

    expect(meta(page, 'twitter:card')).toBe('summary_large_image');
    expect(meta(page, 'og:image')).toBe(image);
    expect(meta(page, 'twitter:image')).toBe(image);
    expect(page.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(
      'https://getpromptscript.dev/playground/'
    );
    // The same build is released, so only the deploy of the dev copy adds it
    expect(meta(page, 'robots')).toBeUndefined();
  });
});
