/**
 * Built-in model profiles.
 *
 * Checked on 2026-12-26 against the provider model and deprecation pages,
 * the Claude Code model configuration, and the GitHub Copilot supported
 * models list. Status and retirement dates follow the provider API; a tool
 * can stop offering a model before the provider does.
 *
 * @module model-profiles
 */

import type { ModelPricing, ModelProfile, ModelStatus } from './types/models.js';

interface ReleaseFields {
  readonly apiId?: string;
  readonly displayName?: string;
  readonly aliases?: readonly string[];
  readonly status?: ModelStatus;
  readonly successor?: string;
  readonly releaseDate?: string;
  readonly retirementDate?: string;
  readonly rejectsSampling?: boolean;
  readonly pricing?: ModelPricing;
  readonly targets?: Readonly<Record<string, string>>;
}

/**
 * Day the built-in prices were read from the Anthropic and OpenAI pricing
 * pages. A price verified later passes its own date.
 */
const PRICES_CHECKED_ON = '2026-10-22';

/**
 * List price in USD per million input and output tokens. Models that
 * neither the provider pricing page nor the OpenRouter listing prices
 * carry no price.
 */
function usd(input: number, output: number, checkedOn = PRICES_CHECKED_ON): ModelPricing {
  return { inputUsdPerMillion: input, outputUsdPerMillion: output, checkedOn };
}

function release(
  provider: string,
  family: string,
  version: string,
  id: string,
  displayName: string,
  fields: ReleaseFields = {}
): ModelProfile {
  return {
    id,
    provider,
    family,
    version,
    displayName,
    apiId: id,
    aliases: [],
    // A release with a successor is legacy unless it says otherwise.
    status: fields.successor === undefined ? 'current' : 'legacy',
    targets: {},
    ...fields,
  };
}

/**
 * Claude release with the naming Anthropic uses from Claude 4 on:
 * `claude-opus-5-5`, "Claude Opus 5.5", and the short alias `opus-5.5`.
 * The 3.x era put the version first ("Claude 3.5 Sonnet"), so those
 * releases pass `displayName` themselves.
 */
function claude(
  line: string,
  version: string,
  fields: ReleaseFields & { readonly id?: string } = {}
): ModelProfile {
  const { id = `claude-${line}-${version.replaceAll('.', '-')}`, displayName, ...rest } = fields;
  const name = `${line.charAt(0).toUpperCase()}${line.slice(1)}`;
  return release(
    'anthropic',
    `claude-${line}`,
    version,
    id,
    displayName ?? `Claude ${name} ${version}`,
    {
      aliases: [`${line}-${version}`],
      ...rest,
    }
  );
}

const openai = (
  family: string,
  version: string,
  id: string,
  displayName: string,
  fields?: ReleaseFields
): ModelProfile => release('openai', family, version, id, displayName, fields);

const google = (
  family: string,
  version: string,
  id: string,
  displayName: string,
  fields?: ReleaseFields
): ModelProfile => release('google', family, version, id, displayName, fields);

const xai = (
  family: string,
  version: string,
  id: string,
  displayName: string,
  fields?: ReleaseFields
): ModelProfile => release('xai', family, version, id, displayName, fields);

/**
 * Built-in model profiles, grouped by provider and family, oldest first.
 *
 * @internal Raw profile data, read through getModelCatalog.
 */
export const MODEL_PROFILES: readonly ModelProfile[] = [
  // Anthropic. Claude 4.7 and later reject the sampling parameters:
  // https://platform.claude.com/docs/en/build-with-claude/thinking/reference/configuration#sampling-parameters
  claude('opus', '4', {
    apiId: 'claude-opus-4-20250514',
    status: 'retired',
    successor: 'claude-opus-4-1',
    releaseDate: '2025-05-22',
    retirementDate: '2026-06-15',
    pricing: usd(15, 75),
  }),
  claude('opus', '4.1', {
    apiId: 'claude-opus-4-1-20250805',
    status: 'retired',
    successor: 'claude-opus-4-5',
    releaseDate: '2025-08-05',
    retirementDate: '2026-08-05',
    pricing: usd(15, 75),
  }),
  claude('opus', '4.5', {
    apiId: 'claude-opus-4-5-20251101',
    status: 'deprecated',
    successor: 'claude-opus-4-6',
    releaseDate: '2025-11-24',
    retirementDate: '2027-01-22',
    pricing: usd(5, 25),
  }),
  claude('opus', '4.6', { successor: 'claude-opus-4-7', pricing: usd(5, 25) }),
  claude('opus', '4.7', {
    rejectsSampling: true,
    successor: 'claude-opus-4-8',
    pricing: usd(5, 25),
  }),
  claude('opus', '4.8', { rejectsSampling: true, successor: 'claude-opus-5', pricing: usd(5, 25) }),
  claude('opus', '5', {
    rejectsSampling: true,
    successor: 'claude-opus-5-5',
    releaseDate: '2026-07-24',
    pricing: usd(5, 25),
  }),
  claude('opus', '5.5', {
    successor: 'claude-opus-5-6',
    rejectsSampling: true,
    releaseDate: '2026-09-22',
    pricing: usd(4, 20),
  }),
  claude('opus', '5.6', {
    rejectsSampling: true,
    releaseDate: '2026-12-21',
    pricing: usd(4, 20, '2026-12-26'),
  }),
  claude('sonnet', '3.5', {
    id: 'claude-3-5-sonnet',
    apiId: 'claude-3-5-sonnet-20241022',
    displayName: 'Claude 3.5 Sonnet',
    aliases: ['sonnet-3.5', 'claude-3-5-sonnet-latest'],
    status: 'retired',
    successor: 'claude-3-7-sonnet',
    releaseDate: '2024-10-22',
    retirementDate: '2025-10-28',
  }),
  claude('sonnet', '3.7', {
    id: 'claude-3-7-sonnet',
    apiId: 'claude-3-7-sonnet-20250219',
    displayName: 'Claude 3.7 Sonnet',
    aliases: ['sonnet-3.7', 'claude-3-7-sonnet-latest'],
    status: 'retired',
    successor: 'claude-sonnet-4',
    releaseDate: '2025-02-24',
    retirementDate: '2026-02-19',
  }),
  claude('sonnet', '4', {
    apiId: 'claude-sonnet-4-20250514',
    status: 'retired',
    successor: 'claude-sonnet-4-5',
    releaseDate: '2025-05-22',
    retirementDate: '2026-06-15',
    pricing: usd(3, 15),
  }),
  claude('sonnet', '4.5', {
    apiId: 'claude-sonnet-4-5-20250929',
    status: 'retired',
    successor: 'claude-sonnet-4-6',
    releaseDate: '2025-09-29',
    retirementDate: '2026-11-30',
    pricing: usd(3, 15),
  }),
  claude('sonnet', '4.6', { successor: 'claude-sonnet-5', pricing: usd(3, 15) }),
  claude('sonnet', '5', {
    rejectsSampling: true,
    successor: 'claude-sonnet-5-5',
    releaseDate: '2026-06-30',
    pricing: usd(2, 10),
  }),
  claude('sonnet', '5.5', {
    successor: 'claude-sonnet-5-6',
    rejectsSampling: true,
    releaseDate: '2026-09-28',
    pricing: usd(2, 10),
  }),
  claude('sonnet', '5.6', {
    rejectsSampling: true,
    releaseDate: '2026-12-21',
    pricing: usd(2, 10, '2026-12-26'),
  }),
  claude('haiku', '3.5', {
    id: 'claude-3-5-haiku',
    apiId: 'claude-3-5-haiku-20241022',
    displayName: 'Claude 3.5 Haiku',
    aliases: ['haiku-3.5', 'claude-3-5-haiku-latest'],
    status: 'retired',
    successor: 'claude-haiku-4-5',
    releaseDate: '2024-10-22',
    retirementDate: '2026-02-19',
    pricing: usd(0.8, 4),
  }),
  claude('haiku', '4.5', {
    successor: 'claude-haiku-5-5',
    apiId: 'claude-haiku-4-5-20251001',
    releaseDate: '2025-10-15',
    pricing: usd(1, 5),
  }),
  claude('haiku', '5.5', {
    rejectsSampling: true,
    releaseDate: '2026-10-07',
    // Price for prompts up to 100K tokens; longer prompts cost five times as much.
    pricing: usd(0.1, 0.5),
  }),
  claude('fable', '5', {
    rejectsSampling: true,
    successor: 'claude-fable-5-1',
    releaseDate: '2026-06-09',
    pricing: usd(10, 50),
  }),
  // Factory AI writes the version of these two with a dot: https://docs.factory.com/models
  claude('fable', '5.1', {
    successor: 'claude-fable-5-2',
    rejectsSampling: true,
    releaseDate: '2026-09-01',
    pricing: usd(10, 50),
    targets: { factory: 'claude-fable-5.1' },
  }),
  claude('fable', '5.2', {
    rejectsSampling: true,
    releaseDate: '2026-11-09',
    pricing: usd(8, 40, '2026-12-26'),
    targets: { factory: 'claude-fable-5.2' },
  }),
  claude('mythos', '5', {
    rejectsSampling: true,
    successor: 'claude-mythos-5-1',
    releaseDate: '2026-06-09',
    pricing: usd(10, 50),
  }),
  claude('mythos', '5.1', {
    successor: 'claude-mythos-5-2',
    rejectsSampling: true,
    releaseDate: '2026-09-01',
    pricing: usd(10, 50),
  }),
  claude('mythos', '5.2', {
    rejectsSampling: true,
    releaseDate: '2026-11-09',
    pricing: usd(8, 40, '2026-12-26'),
  }),

  // OpenAI
  openai('gpt-4o', '4o', 'gpt-4o', 'GPT-4o', {
    status: 'deprecated',
    successor: 'gpt-6-luna',
    releaseDate: '2024-05-13',
    retirementDate: '2027-01-14',
    pricing: usd(2.5, 10),
  }),
  openai('gpt', '4.1', 'gpt-4.1', 'GPT-4.1', {
    status: 'deprecated',
    successor: 'gpt-6-luna',
    releaseDate: '2025-04-14',
    retirementDate: '2027-01-14',
    pricing: usd(2, 8),
  }),
  openai('gpt', '5', 'gpt-5', 'GPT-5', {
    status: 'retired',
    successor: 'gpt-5.1',
    releaseDate: '2025-08-07',
    retirementDate: '2026-12-11',
    pricing: usd(1.25, 10),
  }),
  openai('gpt', '5.1', 'gpt-5.1', 'GPT-5.1', {
    status: 'deprecated',
    successor: 'gpt-6.2-sol',
    releaseDate: '2025-11-13',
    retirementDate: '2027-04-01',
    pricing: usd(1.25, 10),
  }),
  openai('gpt', '5.2', 'gpt-5.2', 'GPT-5.2', {
    successor: 'gpt-5.4',
    releaseDate: '2025-12-11',
    pricing: usd(1.75, 14),
  }),
  openai('gpt', '5.4', 'gpt-5.4', 'GPT-5.4', {
    successor: 'gpt-5.5',
    releaseDate: '2026-03-05',
    pricing: usd(2.5, 15),
  }),
  openai('gpt', '5.5', 'gpt-5.5', 'GPT-5.5', {
    successor: 'gpt-5.6-sol',
    releaseDate: '2026-04-24',
    pricing: usd(5, 30),
  }),
  openai('gpt-mini', '5', 'gpt-5-mini', 'GPT-5 mini', {
    status: 'retired',
    successor: 'gpt-5.4-mini',
    releaseDate: '2025-08-07',
    retirementDate: '2026-12-11',
    pricing: usd(0.25, 2),
  }),
  openai('gpt-mini', '5.4', 'gpt-5.4-mini', 'GPT-5.4 mini', {
    successor: 'gpt-5.6-terra',
    releaseDate: '2026-03-17',
    pricing: usd(0.75, 4.5),
  }),
  openai('gpt-nano', '5', 'gpt-5-nano', 'GPT-5 nano', {
    status: 'retired',
    successor: 'gpt-5.4-nano',
    releaseDate: '2025-08-07',
    retirementDate: '2026-12-11',
    pricing: usd(0.05, 0.4),
  }),
  openai('gpt-nano', '5.4', 'gpt-5.4-nano', 'GPT-5.4 nano', {
    status: 'deprecated',
    successor: 'gpt-5.6-luna',
    releaseDate: '2026-03-17',
    retirementDate: '2027-04-01',
    pricing: usd(0.2, 1.25),
  }),
  openai('gpt-codex', '5', 'gpt-5-codex', 'GPT-5-Codex', {
    status: 'retired',
    successor: 'gpt-5.1-codex',
    retirementDate: '2026-07-23',
  }),
  // The OpenAI pricing page lists no codex release before 5.3, so the
  // 5.1 and 5.2 codex releases take the price of the OpenRouter listing.
  openai('gpt-codex', '5.1', 'gpt-5.1-codex', 'GPT-5.1-Codex', {
    status: 'retired',
    successor: 'gpt-5.2-codex',
    releaseDate: '2025-11-13',
    retirementDate: '2026-07-23',
    pricing: usd(1.25, 10, '2026-10-26'),
  }),
  openai('gpt-codex', '5.2', 'gpt-5.2-codex', 'GPT-5.2-Codex', {
    status: 'retired',
    successor: 'gpt-5.3-codex',
    releaseDate: '2026-01-14',
    retirementDate: '2026-07-23',
    pricing: usd(1.75, 14, '2026-10-26'),
  }),
  openai('gpt-codex', '5.3', 'gpt-5.3-codex', 'GPT-5.3-Codex', {
    status: 'deprecated',
    successor: 'gpt-6.2-sol',
    releaseDate: '2026-02-24',
    retirementDate: '2027-04-01',
    pricing: usd(1.75, 14),
  }),
  openai('gpt-codex-max', '5.1', 'gpt-5.1-codex-max', 'GPT-5.1-Codex-Max', {
    status: 'retired',
    successor: 'gpt-5.2-codex',
    releaseDate: '2025-12-04',
    retirementDate: '2026-07-23',
    pricing: usd(1.25, 10, '2026-10-26'),
  }),
  openai('gpt-codex-mini', '5.1', 'gpt-5.1-codex-mini', 'GPT-5.1-Codex-Mini', {
    status: 'retired',
    successor: 'gpt-5.6-terra',
    releaseDate: '2025-11-13',
    retirementDate: '2026-07-23',
    pricing: usd(0.25, 2, '2026-10-26'),
  }),
  openai('gpt-sol', '5.6', 'gpt-5.6-sol', 'GPT-5.6 Sol', {
    successor: 'gpt-6-astra',
    releaseDate: '2026-07-09',
    pricing: usd(4, 20),
  }),
  openai('gpt-sol', '6', 'gpt-6-sol', 'GPT-6 Sol', {
    successor: 'gpt-6.1-sol',
    releaseDate: '2026-09-22',
    pricing: usd(2, 10),
  }),
  openai('gpt-sol', '6.1', 'gpt-6.1-sol', 'GPT-6.1 Sol', {
    successor: 'gpt-6.2-sol',
    releaseDate: '2026-09-29',
    pricing: usd(2, 10),
  }),
  openai('gpt-sol', '6.2', 'gpt-6.2-sol', 'GPT-6.2 Sol', {
    releaseDate: '2026-11-17',
    pricing: usd(2, 10, '2026-12-26'),
  }),
  openai('gpt-terra', '5.6', 'gpt-5.6-terra', 'GPT-5.6 Terra', {
    successor: 'gpt-6.1-terra',
    releaseDate: '2026-07-09',
    pricing: usd(2, 12),
  }),
  openai('gpt-terra', '6.1', 'gpt-6.1-terra', 'GPT-6.1 Terra', {
    releaseDate: '2026-10-26',
    pricing: usd(1, 5, '2026-12-26'),
  }),
  openai('gpt-luna', '5.6', 'gpt-5.6-luna', 'GPT-5.6 Luna', {
    successor: 'gpt-6-luna',
    releaseDate: '2026-07-09',
    pricing: usd(0.2, 1.2),
  }),
  openai('gpt-luna', '6', 'gpt-6-luna', 'GPT-6 Luna', {
    releaseDate: '2026-09-22',
    pricing: usd(0.1, 0.5),
  }),
  openai('gpt-astra', '6', 'gpt-6-astra', 'GPT-6 Astra', {
    successor: 'gpt-6.2-astra',
    releaseDate: '2026-09-03',
    pricing: usd(10, 50),
  }),
  openai('gpt-astra', '6.2', 'gpt-6.2-astra', 'GPT-6.2 Astra', {
    successor: 'gpt-6.3-astra',
    releaseDate: '2026-11-17',
    pricing: usd(8, 40, '2026-12-26'),
  }),
  openai('gpt-astra', '6.3', 'gpt-6.3-astra', 'GPT-6.3 Astra', {
    releaseDate: '2026-12-11',
    pricing: usd(8, 40, '2026-12-26'),
  }),
  openai('o3', '3', 'o3', 'o3', {
    status: 'retired',
    successor: 'gpt-6.2-sol',
    releaseDate: '2025-04-16',
    retirementDate: '2026-12-11',
    pricing: usd(2, 8),
  }),
  openai('o4-mini', '4', 'o4-mini', 'o4-mini', {
    status: 'retired',
    successor: 'gpt-5.4-mini',
    releaseDate: '2025-04-16',
    retirementDate: '2026-10-23',
    pricing: usd(1.1, 4.4),
  }),

  // Google
  google('gemini-pro', '2.5', 'gemini-2.5-pro', 'Gemini 2.5 Pro', {
    status: 'retired',
    successor: 'gemini-3.8-flash',
    releaseDate: '2025-06-17',
    retirementDate: '2026-12-01',
  }),
  google('gemini-pro', '3.1', 'gemini-3.1-pro-preview', 'Gemini 3.1 Pro', {
    aliases: ['Gemini 3.1 Pro Preview'],
    releaseDate: '2026-02-19',
  }),
  google('gemini-flash', '2.5', 'gemini-2.5-flash', 'Gemini 2.5 Flash', {
    status: 'retired',
    successor: 'gemini-3.5-flash-lite',
    releaseDate: '2025-06-17',
    retirementDate: '2026-12-01',
  }),
  google('gemini-flash', '3.5', 'gemini-3.5-flash', 'Gemini 3.5 Flash', {
    successor: 'gemini-3.6-flash',
    releaseDate: '2026-05-19',
  }),
  google('gemini-flash', '3.6', 'gemini-3.6-flash', 'Gemini 3.6 Flash', {
    successor: 'gemini-3.7-flash',
    releaseDate: '2026-07-21',
  }),
  google('gemini-flash', '3.7', 'gemini-3.7-flash', 'Gemini 3.7 Flash', {
    successor: 'gemini-3.8-flash',
    releaseDate: '2026-08-13',
  }),
  google('gemini-flash', '3.8', 'gemini-3.8-flash', 'Gemini 3.8 Flash', {
    releaseDate: '2026-09-02',
  }),
  google('gemini-flash-lite', '2.5', 'gemini-2.5-flash-lite', 'Gemini 2.5 Flash-Lite', {
    successor: 'gemini-3.1-flash-lite',
    releaseDate: '2025-07-22',
  }),
  google('gemini-flash-lite', '3.1', 'gemini-3.1-flash-lite', 'Gemini 3.1 Flash-Lite', {
    status: 'deprecated',
    successor: 'gemini-3.5-flash-lite',
    releaseDate: '2026-05-07',
    retirementDate: '2027-05-07',
  }),
  google('gemini-flash-lite', '3.5', 'gemini-3.5-flash-lite', 'Gemini 3.5 Flash-Lite', {
    releaseDate: '2026-07-21',
  }),
  google('gemini-argon', '4', 'gemini-4-argon', 'Gemini 4 Argon', {
    status: 'retired',
    successor: 'gemini-4-carbon',
    releaseDate: '2026-10-13',
    retirementDate: '2026-12-15',
  }),
  google('gemini-carbon', '4', 'gemini-4-carbon', 'Gemini 4 Carbon', {
    aliases: ['Gemini Carbon'],
    releaseDate: '2026-11-10',
  }),
  google('gemini-hydrogen', '4', 'gemini-4-hydrogen', 'Gemini 4 Hydrogen', {
    aliases: ['Gemini Hydrogen'],
    releaseDate: '2026-11-12',
  }),
  google('gemini-neon', '4', 'gemini-4-neon', 'Gemini 4 Neon', {
    aliases: ['Gemini Neon'],
    releaseDate: '2026-11-18',
  }),
  google('gemini-helium', '4', 'gemini-helium', 'Gemini Helium', {
    releaseDate: '2026-12-18',
  }),

  // xAI
  xai('grok', '4.5', 'grok-4.5', 'Grok 4.5', { successor: 'grok-4.6' }),
  xai('grok', '4.6', 'grok-4.6', 'Grok 4.6', { successor: 'grok-4.7' }),
  xai('grok', '4.7', 'grok-4.7', 'Grok 4.7'),
];
