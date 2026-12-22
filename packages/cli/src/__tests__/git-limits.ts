/** Vitest cannot time out a blocked event loop, so a stuck Git has to be killed by the call itself. */
export const GIT_SPEC_LIMITS = { timeout: 30_000, killSignal: 'SIGKILL' } as const;
