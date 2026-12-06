import { areLegalActionsEqual, type TimeLimitedIterativeDeepeningAlphaBetaSearchResult as TimedResult } from '../../src/domain/shogi/twoPlyAlphaBetaAi';

type SearchObservation =
  | { kind: 'returned'; result: TimedResult }
  | { kind: 'failed'; detail: string };

type SearchOutcome =
  | { status: 'completed' | 'completed-before-timeout'; depth: number; score: number }
  | { status: 'timeout' | 'terminal' | 'invalid-result'; depth: null; score: null }
  | { status: 'execution-error'; detail: string; depth: null; score: null };

/** Interpret existing observations without starting a search. */
export function classifySearchOutcome(observation: SearchObservation): SearchOutcome {
  if (observation.kind === 'failed') {
    return { status: 'execution-error', detail: observation.detail, depth: null, score: null };
  }
  const r = observation.result;
  if (r.resultSource === 'no-legal-actions' || r.resultSource === 'ended-position') {
    return { status: 'terminal', depth: null, score: null };
  }
  if (r.timedOut && r.completedDepth === 0 && r.depth === 0 && r.iterations.length === 0 &&
      (r.resultSource === 'partial-root' || r.resultSource === 'fallback')) {
    return { status: 'timeout', depth: null, score: null };
  }

  const last = r.iterations.at(-1);
  const score = r.selectedEvaluation;
  if (r.resultSource !== 'completed-iteration' || !last ||
      !Number.isSafeInteger(r.requestedMaxDepth) || r.completedDepth < 1 || r.completedDepth > r.requestedMaxDepth ||
      r.timedOut !== (r.completedDepth < r.requestedMaxDepth) ||
      r.completedDepth !== r.iterations.length || !r.iterations.every((item, i) => item.depth === i + 1) ||
      last.depth !== r.completedDepth || r.depth !== r.completedDepth ||
      score === null || !Number.isFinite(score) || last.selectedEvaluation !== score ||
      !last.selectedAction || !r.selectedAction || !areLegalActionsEqual(last.selectedAction, r.selectedAction) ||
      !r.principalVariation.length || !areLegalActionsEqual(r.principalVariation[0], r.selectedAction) ||
      last.principalVariation.length !== r.principalVariation.length ||
      !last.principalVariation.every((action, i) => areLegalActionsEqual(action, r.principalVariation[i]))) {
    return { status: 'invalid-result', depth: null, score: null };
  }

  return { status: r.timedOut ? 'completed-before-timeout' : 'completed', depth: r.completedDepth, score };
}
