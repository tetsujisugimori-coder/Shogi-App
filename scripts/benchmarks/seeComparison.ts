import assert from 'node:assert/strict';
import { isPlayerInCheck } from '../../src/domain/shogi/checkmate';
import { getLegalActions } from '../../src/domain/shogi/legalActions';
import type { AlphaBetaSearchOptions } from '../../src/domain/shogi/twoPlyAlphaBetaAi';
import { checkEvasionPositions } from './checkEvasionPositions';
import { valueHash } from './journalIO';
import { apply, validateResult, type Result } from './tacticalDiagnostics';
import { constructed, type TacticalPosition } from './tacticalPositions';
import { loadPositions } from './tacticalQuality';

export const settings = {
  evaluationPreset: 'standard',
  repetitions: 5,
  fixedDepth: 3,
  timedMaxDepth: 4,
  budgetMs: 100,
  workers: 1,
  options: {
    killerMoves: false,
    usePreviousIterationPv: false,
    useTranspositionTable: false,
    quiescence: { maxTacticalDepth: 0, moveOrdering: 'original' },
  },
} as const satisfies { options: AlphaBetaSearchOptions } & Record<string, unknown>;

const expected: Record<string, string> = {
  capture: 'capture the undefended pawn at (4,4) with the rook at (5,4)',
  recapture: 'avoid the rook capture at (4,4) defended by a gold',
  'recapture-gote': 'avoid the same poisoned capture in the opposite orientation',
  'hirate-exchange': 'legal replay, hand and history preserved; no exact best-action oracle',
  'mate-sente': 'one-ply checkmate for sente',
  'mate-gote': 'one-ply checkmate for gote',
  'mate-three': 'three-ply checkmate when the result reaches depth 3',
  'mixed-distance': 'one-ply checkmate preferred over longer winning lines',
  evasion: 'the selected action resolves check',
  'single-evasion': 'the sole legal evasion',
  'single-evasion-gote': 'the sole legal evasion in the opposite orientation',
  'non-root-multiple-captures': 'legal PV; no exact best-action oracle for this SEE exposure fixture',
};

export function comparisonPositions() {
  const nonRoot: TacticalPosition = {
    id: 'non-root-multiple-captures',
    state: constructed('non-root-multiple-captures', [
      [8, 8, 'king', 'sente'], [0, 8, 'king', 'gote'],
      [1, 2, 'pawn', 'sente'], [0, 2, 'silver', 'gote'], [4, 4, 'rook', 'sente'],
      [4, 5, 'rook', 'gote'], [2, 0, 'pawn', 'sente'],
    ]),
    origin: 'constructed from measure-see-move-ordering.ts nonRootMultipleCaptures',
    purpose: expected['non-root-multiple-captures'],
    referenceWinner: 'sente',
    referenceDepth: 3,
    expectation: 'avoid-loss',
  };
  const candidates = [...checkEvasionPositions(), nonRoot];
  return loadPositions(Object.keys(expected).map(id => {
    const position = candidates.find(candidate => candidate.id === id);
    assert.ok(position, `missing position: ${id}`);
    return position;
  }));
}

const modes = ['standard', 'static-exchange'] as const;
export function buildPlan(source: { head: string; tree: string }, positions: TacticalPosition[]) {
  const fixtures = positions.map(position => ({
    id: position.id,
    hash: valueHash(position.state),
    turn: position.state.turn,
    expectation: expected[position.id],
  }));
  const trials = fixtures.flatMap((position, index) => (['fixed', 'timed'] as const).flatMap(kind =>
    Array.from({ length: settings.repetitions }, (_, repetition) => {
      const orders = (index + repetition) % 2 === 0 ? modes : [...modes].reverse();
      return orders.map(ordering => ({ position, kind, repetition: repetition + 1, ordering }));
    }).flat(),
  )).map((trial, index) => ({ id: index + 1, ...trial, options: { ...settings.options, moveOrdering: trial.ordering } }));
  return { schema: 1, source, settings, fixtures, trials };
}

export type Plan = ReturnType<typeof buildPlan>;
export type Trial = Plan['trials'][number];

export type Observation = {
  trial: Trial;
  status: number | null;
  signal: NodeJS.Signals | null;
  processError: string | null;
  elapsedMs: number;
  stdout: string;
  stderr: string;
  result: Result | null;
};

type Assessed = {
  status: 'completed' | 'completed-before-timeout' | 'timeout' | 'execution-error' | 'invalid';
  depth?: number;
  finiteScore?: number;
  terminal?: string | null;
  action?: Result['selectedAction'];
  pv?: Result['principalVariation'];
  visited?: number;
  elapsedMs?: number;
  expectation?: 'met' | 'missed' | 'unscored';
  reason?: string;
};

const fixedCondition = { depth: settings.fixedDepth, q: 0, budget: null };
const timedCondition = { depth: settings.timedMaxDepth, q: 0, budget: settings.budgetMs };

export function assess(trial: Trial, position: TacticalPosition, observation: Observation): Assessed {
  if (valueHash(position.state) !== trial.position.hash || valueHash(trial) !== valueHash(observation.trial)) {
    return { status: 'invalid', reason: 'plan or state mismatch' };
  }
  if (observation.status !== 0 || observation.signal !== null || observation.processError !== null) {
    return { status: 'execution-error', reason: observation.processError ?? observation.signal ?? `exit ${observation.status}` };
  }
  const result = observation.result;
  if (!result) return { status: 'invalid', reason: 'missing search result' };
  try {
    assert.ok(Number.isFinite(observation.elapsedMs) && observation.elapsedMs >= 0, 'invalid worker time');
    assert.equal('resultSource' in result, trial.kind === 'timed', 'wrong result mode');
    // Existing tactical verifier is tied to max depth 4 for timed trials.
    // For partial-root it validates the attempted depth and legal root bookkeeping.
    validateResult(position, trial.kind === 'fixed' ? fixedCondition : timedCondition, result);
    if ('resultSource' in result) {
      assert.equal(result.timedOut, result.completedDepth < settings.timedMaxDepth);
      assert.ok(['completed-iteration', 'partial-root', 'fallback'].includes(result.resultSource));
      assert.equal(result.iterations.length, result.completedDepth);
      for (const [i, iteration] of result.iterations.entries()) {
        assert.equal(iteration.depth, i + 1);
        validateResult(position, { ...fixedCondition, depth: iteration.depth }, iteration);
      }
      if (result.resultSource !== 'completed-iteration') {
        assert.equal(result.completedDepth, 0);
        return { status: 'timeout', elapsedMs: result.elapsedMilliseconds };
      }
    }
    const terminal = result.evaluationBreakdown?.terminal;
    const score = result.selectedEvaluation;
    assert.notEqual(terminal, undefined);
    assert.ok(terminal === 'win' ? score === Infinity
      : terminal === 'loss' ? score === -Infinity
      : terminal === 'draw' ? score === 0 : Number.isFinite(score));
    const action = result.selectedAction;
    let expectation: Assessed['expectation'] = 'unscored';
    if (position.target && action) {
      const { from, to, avoid } = position.target;
      const hit = action.kind === 'move' && action.from.row === from[0] && action.from.col === from[1] &&
        action.to.row === to[0] && action.to.col === to[1];
      expectation = hit !== avoid ? 'met' : 'missed';
    } else if (position.expectation === 'shortest-win') {
      const distance = position.id === 'mate-three' ? 3 : 1;
      const pv = result.principalVariation;
      if (result.depth >= distance) {
        const leaf = pv.reduce(apply, position.state);
        expectation = pv.length === distance && leaf.result?.endReason === 'checkmate' &&
          leaf.result.winner === position.referenceWinner ? 'met' : 'missed';
      }
    } else if (position.state.status === 'check' && action) {
      const next = apply(position.state, action);
      const single = position.id.startsWith('single-evasion');
      expectation = !isPlayerInCheck(next, position.state.turn) &&
        (!single || getLegalActions(position.state).length === 1) ? 'met' : 'missed';
    }
    return {
      status: 'timedOut' in result && result.timedOut ? 'completed-before-timeout' : 'completed',
      depth: result.depth, terminal, finiteScore: terminal === null ? score! : undefined,
      action, pv: result.principalVariation, visited: result.visitedPositionCount,
      elapsedMs: result.elapsedMilliseconds, expectation,
    };
  } catch (error) {
    return { status: 'invalid', reason: error instanceof Error ? error.message : String(error) };
  }
}

export function summarize(plan: Plan, positions: TacticalPosition[], observations: Observation[]) {
  const expectedTrials = new Map(plan.trials.map(trial => [trial.id, trial]));
  const positionById = new Map(positions.map(position => [position.id, position]));
  const byId = new Map<number, Observation[]>();
  for (const observation of observations) {
    const id = observation.trial.id;
    assert.ok(expectedTrials.has(id), `unexpected trial ${id}`);
    const existing = byId.get(id) ?? [];
    existing.push(observation);
    byId.set(id, existing);
  }
  const trials = plan.trials.map(trial => {
    const rows = byId.get(trial.id) ?? [];
    const position = positionById.get(trial.position.id);
    assert.ok(position);
    const assessment = rows.length === 0 ? { status: 'not-run' as const }
      : rows.length > 1 ? { status: 'duplicate' as const, count: rows.length }
      : assess(trial, position, rows[0]);
    return { trial, assessment };
  });
  const pairs = plan.trials.filter(t => t.ordering === 'standard').map(trial => {
    const candidate = plan.trials.find(t => t.ordering === 'static-exchange' &&
      t.kind === trial.kind && t.repetition === trial.repetition && t.position.id === trial.position.id);
    assert.ok(candidate);
    const baseline = trials[trial.id - 1].assessment;
    const see = trials[candidate.id - 1].assessment;
    const usable = (r: typeof baseline): r is Assessed => r.status === 'completed' || r.status === 'completed-before-timeout';
    const comparable = usable(baseline) && usable(see) && baseline.depth === see.depth;
    return {
      trial: trial.id,
      candidate: candidate.id,
      kind: trial.kind,
      depthDifference: usable(baseline) && usable(see) ? see.depth! - baseline.depth! : null,
      scoreDifference: comparable && baseline.finiteScore !== undefined && see.finiteScore !== undefined
        ? see.finiteScore - baseline.finiteScore : null,
      nodesDifference: comparable ? see.visited! - baseline.visited! : null,
      actionChanged: comparable ? valueHash(baseline.action) !== valueHash(see.action) : null,
      pvChanged: comparable ? valueHash(baseline.pv) !== valueHash(see.pv) : null,
      terminalChanged: comparable ? baseline.terminal !== see.terminal : null,
      apiTimeDifferenceMs: comparable ? see.elapsedMs! - baseline.elapsedMs! : null,
    };
  });
  const counts = (['fixed', 'timed'] as const).flatMap(kind => modes.map(ordering => {
    const group = trials.filter(row => row.trial.kind === kind && row.trial.ordering === ordering);
    const statuses = ['completed', 'completed-before-timeout', 'timeout', 'execution-error', 'invalid', 'not-run', 'duplicate'] as const;
    return { kind, ordering, expected: group.length,
      byStatus: Object.fromEntries(statuses.map(status => [status, group.filter(row => row.assessment.status === status).length])) };
  }));
  return { planHash: valueHash(plan), counts, trials, pairs };
}
