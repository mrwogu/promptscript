import type { CompileResult } from '@promptscript/browser-compiler';
import { createOutputPlan } from '@promptscript/core';
import type { KnownTarget, OutputPlanCandidate } from '@promptscript/core';
import { usePlaygroundStore } from '../store';

const STATS = { resolveTime: 0, validateTime: 0, formatTime: 0, totalTime: 0 };

/** One primary file per owner, as the browser compiler plans them. */
export function primary(
  owner: KnownTarget,
  path: string,
  content: string,
  additionalPaths: string[] = []
): OutputPlanCandidate {
  const additionalFiles = additionalPaths.map((extra) => ({ path: extra, content: extra }));
  return { owner, role: 'primary', output: { path, content, additionalFiles } };
}

/** Plan the candidates and load them into the store like a finished compile. */
export function showPlanned(candidates: OutputPlanCandidate[]): void {
  const plan = createOutputPlan(candidates);
  const result: CompileResult = {
    success: true,
    outputs: new Map(
      plan.files.map((file) => [file.path, { path: file.path, content: file.content }])
    ),
    outputOwners: plan.owners,
    outputPlan: plan,
    errors: [],
    warnings: [],
    stats: STATS,
  };
  usePlaygroundStore.getState().setCompileResult(result);
}
