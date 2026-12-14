import { describe, expect, it } from 'vitest';
import { getLegalActions } from '../domain/shogi/legalActions';
import { resolveSearchEvaluationPreset } from '../domain/shogi/searchEvaluationPresets';
import { evaluateSearchPositionBreakdown } from '../domain/shogi/twoPlyMinimaxAi';
import { apply } from '../../scripts/benchmarks/tacticalDiagnostics';
import { assess, buildPlan, comparisonPositions, summarize, type Observation, type Trial } from '../../scripts/benchmarks/seeComparison';

const positions = comparisonPositions();
const plan = buildPlan({ head: 'synthetic-head', tree: 'synthetic-tree' }, positions);
const position = positions[0];
const [baseline, candidate] = plan.trials;
const timed = plan.trials.find(t => t.position.id === position.id && t.kind === 'timed')!;
const actions = getLegalActions(position.state);
const action = actions.find(a => a.kind === 'move' && a.from.row === 5 && a.from.col === 4 &&
  a.to.row === 4 && a.to.col === 4)!;
const breakdown = evaluateSearchPositionBreakdown(apply(position.state, action),
  position.state.turn, resolveSearchEvaluationPreset('standard'));
const result = {
  selectedAction: action, principalVariation: [action], evaluationBreakdown: breakdown,
  selectedEvaluation: breakdown.total, depth: 3, elapsedMilliseconds: 12,
  visitedPositionCount: 22, rootLegalActionCount: actions.length, cutoffCount: 0, skippedActionCount: 0,
  quiescenceCutoffCount: 0, quiescenceLeafCount: 0, quiescenceSkippedActionCount: 0, quiescenceVisitedPositionCount: 0,
};
const record = (trial: Trial, patch: Partial<Observation> = {}): Observation => ({
  trial, result, status: 0, signal: null, processError: null, stdout: '', stderr: '', elapsedMs: 25, ...patch,
});
const iteration = { ...result, depth: 1 };
const interrupted = {
  ...iteration, requestedMaxDepth: 4, completedDepth: 1, timedOut: true,
  resultSource: 'completed-iteration' as const, iterations: [iteration],
  totalVisitedPositionCount: 22, totalCutoffCount: 0, totalSkippedActionCount: 0,
  totalQuiescenceCutoffCount: 0, totalQuiescenceLeafCount: 0, totalQuiescenceSkippedActionCount: 0, totalQuiescenceVisitedPositionCount: 0,
};

describe('phase 2 SEE comparison with fabricated observations', () => {
  it('fixes 12 distinct positions and changes only move ordering within each pair', () => {
    expect(new Set(plan.fixtures.map(p => p.hash)).size).toBe(12);
    expect(plan.trials).toHaveLength(240);
    const pairs = Array.from({ length: 120 }, (_, i) => plan.trials.slice(i * 2, i * 2 + 2));
    const starts = { standard: 0, 'static-exchange': 0 };
    for (const [first, second] of pairs) {
      const { moveOrdering: m1, ...o1 } = first.options;
      const { moveOrdering: m2, ...o2 } = second.options;
      expect(new Set([m1, m2])).toEqual(new Set(['standard', 'static-exchange']));
      expect(o1).toEqual(o2);
      expect(first.position).toEqual(second.position);
      expect(first.kind).toBe(second.kind);
      expect(first.repetition).toBe(second.repetition);
      starts[first.ordering]++;
    }
    expect(starts).toEqual({ standard: 60, 'static-exchange': 60 });
    for (const fixture of positions.filter(p => p.id.startsWith('single-evasion'))) {
      expect(getLegalActions(fixture.state)).toHaveLength(1);
    }
  });

  it('reports comparable fixed pairs and missing trials', () => {
    const s = summarize(plan, positions, [record(baseline), record(candidate)]);
    expect(s.pairs[0]).toMatchObject({ scoreDifference: 0, nodesDifference: 0,
      actionChanged: false, pvChanged: false, apiTimeDifferenceMs: 0 });
    expect(s.trials[0].assessment).toMatchObject({ status: 'completed', expectation: 'met' });
    expect(s.trials[2].assessment.status).toBe('not-run');
  });

  it('excludes duplicates and pairs with a missing side', () => {
    const s = summarize(plan, positions, [record(baseline), record(baseline)]);
    expect(s.trials[0].assessment.status).toBe('duplicate');
    expect(s.pairs[0].scoreDifference).toBeNull();
  });

  it('distinguishes completion before timeout, fallback and worker failures', () => {
    const fallback = { ...interrupted, resultSource: 'fallback' as const, iterations: [], completedDepth: 0,
      depth: 0, selectedEvaluation: null, evaluationBreakdown: null, principalVariation: [] };
    expect(assess(timed, position, record(timed, { result: interrupted })).status).toBe('completed-before-timeout');
    expect(assess(timed, position, record(timed, { result: fallback })).status).toBe('timeout');
    expect(assess(timed, position, record(timed, { status: 1 })).status).toBe('execution-error');
    expect(assess(timed, position, record(timed, { status: null, signal: 'SIGKILL' })).status).toBe('execution-error');
  });

  it('rejects wrong conditions, illegal PV, damaged iterations and non-finite scores', () => {
    const checks = [
      assess(baseline, position, record(candidate)),
      assess(baseline, position, record(baseline, { result: { ...result, principalVariation: [action, action] } })),
      assess(timed, position, record(timed, { result: { ...interrupted, timedOut: false } })),
      assess(timed, position, record(timed, { result: { ...interrupted, completedDepth: 2, depth: 2 } })),
      assess(baseline, position, record(baseline, { result: { ...result, selectedEvaluation: Infinity } })),
    ];
    expect(checks.map(check => check.status)).toEqual(Array(5).fill('invalid'));
  });

  it('keeps terminal wins visible without a finite score', () => {
    const mate = positions.find(p => p.id === 'mate-sente')!;
    const trial = plan.trials.find(t => t.position.id === mate.id)!;
    const move = getLegalActions(mate.state).find(a => apply(mate.state, a).result?.endReason === 'checkmate')!;
    const evaluationBreakdown = evaluateSearchPositionBreakdown(apply(mate.state, move),
      mate.state.turn, resolveSearchEvaluationPreset('standard'));
    const assessment = assess(trial, mate, record(trial, {
      result: { ...result, selectedAction: move, principalVariation: [move], evaluationBreakdown,
        selectedEvaluation: evaluationBreakdown.total, rootLegalActionCount: getLegalActions(mate.state).length },
    }));
    expect(assessment).toMatchObject({ status: 'completed', terminal: 'win', expectation: 'met' });
    expect(assessment.finiteScore).toBeUndefined();
  });
});
