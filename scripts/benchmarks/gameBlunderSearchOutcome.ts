import { getDisplayEvaluationBreakdown } from '../../src/application/searchEvaluationBreakdownValidation';
import { areLegalActionsEqual, type TimeLimitedIterativeDeepeningAlphaBetaSearchResult as TimedResult } from '../../src/domain/shogi/twoPlyAlphaBetaAi';

type SearchObservation =
  | { kind: 'returned'; result: TimedResult }
  | { kind: 'failed'; detail: string };

type SearchOutcome =
  | { status: 'completed' | 'completed-before-timeout'; depth: number; score: number | null; terminal: 'win' | 'loss' | 'draw' | null }
  | { status: 'timeout' | 'terminal' | 'invalid-result'; depth: null; score: null }
  | { status: 'execution-error'; detail: string; depth: null; score: null };

/** Interpret existing observations without starting a search. */
export function classifySearchOutcome(observation: SearchObservation): SearchOutcome {
  if (observation.kind === 'failed') {
    return { status: 'execution-error', detail: observation.detail, depth: null, score: null };
  }
  const r = observation.result;
  const invalid = { status: 'invalid-result' as const, depth: null, score: null };
  if (!Number.isSafeInteger(r.requestedMaxDepth) || r.requestedMaxDepth < 1) return invalid;
  const noCompletedPass = r.completedDepth === 0 && r.depth === 0 && r.iterations.length === 0;

  if (r.resultSource === 'no-legal-actions' || r.resultSource === 'ended-position') {
    return noCompletedPass && !r.timedOut && r.rootLegalActionCount === 0 &&
      r.selectedAction === null && r.principalVariation.length === 0 && !r.partialRoot &&
      (r.resultSource === 'ended-position' ? r.terminalResult != null : r.terminalResult === undefined)
      ? { status: 'terminal', depth: null, score: null }
      : invalid;
  }
  const hasSelectedLine = r.selectedAction && r.principalVariation.length > 0 &&
    areLegalActionsEqual(r.selectedAction, r.principalVariation[0]);
  if (r.terminalResult !== undefined || !Number.isSafeInteger(r.rootLegalActionCount) || r.rootLegalActionCount < 1) return invalid;
  if (r.resultSource === 'partial-root' || r.resultSource === 'fallback') {
    const validSelection = r.resultSource === 'partial-root'
      ? r.partialRoot?.candidateDepth === 1 && hasSelectedLine &&
        getDisplayEvaluationBreakdown(r.evaluationBreakdown, r.selectedEvaluation) !== null
      : !r.partialRoot && r.selectedAction !== null && r.selectedEvaluation === null && r.principalVariation.length === 0;
    return r.timedOut && noCompletedPass && validSelection
      ? { status: 'timeout', depth: null, score: null }
      : invalid;
  }

  const last = r.iterations.at(-1);
  const score = r.selectedEvaluation;
  const breakdown = getDisplayEvaluationBreakdown(r.evaluationBreakdown, score);
  if (r.resultSource !== 'completed-iteration' || !last ||
      r.partialRoot || r.completedDepth < 1 || r.completedDepth > r.requestedMaxDepth ||
      r.timedOut !== (r.completedDepth < r.requestedMaxDepth) ||
      r.completedDepth !== r.iterations.length || !r.iterations.every((item, i) =>
        item.depth === i + 1 && item.rootLegalActionCount === r.rootLegalActionCount &&
        item.selectedAction !== null && getDisplayEvaluationBreakdown(item.evaluationBreakdown, item.selectedEvaluation) !== null &&
        item.principalVariation.length > 0 && areLegalActionsEqual(item.selectedAction, item.principalVariation[0])) ||
      last.depth !== r.completedDepth || r.depth !== r.completedDepth ||
      score === null || !breakdown || last.selectedEvaluation !== score || last.evaluationBreakdown.terminal !== breakdown.terminal ||
      !last.selectedAction || !r.selectedAction || !areLegalActionsEqual(last.selectedAction, r.selectedAction) ||
      !hasSelectedLine ||
      last.principalVariation.length !== r.principalVariation.length ||
      !last.principalVariation.every((action, i) => areLegalActionsEqual(action, r.principalVariation[i]))) {
    return invalid;
  }

  return {
    status: r.timedOut ? 'completed-before-timeout' : 'completed',
    depth: r.completedDepth,
    score: breakdown.terminal === null ? score : null,
    terminal: breakdown.terminal,
  };
}
