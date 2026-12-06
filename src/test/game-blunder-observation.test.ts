// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { analyzeTimeLimitedIterativeDeepeningAlphaBetaSearch } from '../domain/shogi/twoPlyAlphaBetaAi';
import { tacticalPositions } from '../../scripts/benchmarks/tacticalPositions';
import { fixtureSearch, fixtureStart } from '../../scripts/benchmarks/journalFixtures';
import { JournalWriter } from '../../scripts/benchmarks/journalIO';
import { aggregateJournals, runJournalGame } from '../../scripts/benchmarks/matchJournal';
import { classifySearchOutcome } from '../../scripts/benchmarks/gameBlunderSearchOutcome';
import { reviewJournalMove } from '../../scripts/benchmarks/gameBlunderJournal';

function completed(depth = 1) {
  const start = fixtureStart();
  return analyzeTimeLimitedIterativeDeepeningAlphaBetaSearch(start.initialState, depth, 1000,
    { pieceSafetyMode: 'legacy' }, () => 0, start.conditions.options);
}

describe('search observation classification', () => {
  it('separates a completed search from a completed pass followed by timeout', () => {
    const result = completed();
    expect(classifySearchOutcome({ kind: 'returned', result })).toMatchObject({ status: 'completed', depth: 1 });
    expect(classifySearchOutcome({ kind: 'returned', result: { ...result, requestedMaxDepth: 2, timedOut: true } }))
      .toMatchObject({ status: 'completed-before-timeout', depth: 1, score: result.selectedEvaluation });
  });

  it.each(['partial-root', 'fallback'] as const)('does not score a deadline at %s', resultSource => {
    const complete = completed();
    const details = resultSource === 'fallback'
      ? { selectedEvaluation: null, principalVariation: [] }
      : { partialRoot: { candidateDepth: 1 as const, selectedRootOriginalIndex: 0, completedRootCandidateCount: 1,
        exactRootCandidateCount: 1, attemptedStatistics: complete } };
    const result = { ...complete, ...details, resultSource, timedOut: true, depth: 0, completedDepth: 0, iterations: [] };
    expect(classifySearchOutcome({ kind: 'returned', result })).toEqual({ status: 'timeout', depth: null, score: null });
  });

  it('counts a genuine terminal evaluation as completion without a numeric difference score', () => {
    const state = tacticalPositions().find(position => position.id === 'mixed-distance')!.state;
    const result = analyzeTimeLimitedIterativeDeepeningAlphaBetaSearch(state, 1, 1000,
      { pieceSafetyMode: 'legacy' }, () => 0, fixtureStart().conditions.options);
    expect(result.selectedEvaluation).toBe(Infinity);
    expect(classifySearchOutcome({ kind: 'returned', result }))
      .toEqual({ status: 'completed', depth: 1, score: null, terminal: 'win' });
    let clockReads = 0;
    const partial = analyzeTimeLimitedIterativeDeepeningAlphaBetaSearch(state, 1, 1000,
      { pieceSafetyMode: 'legacy' }, () => clockReads++ < 6 ? 0 : 1000, fixtureStart().conditions.options);
    expect(partial).toMatchObject({ resultSource: 'partial-root', selectedEvaluation: Infinity });
    expect(classifySearchOutcome({ kind: 'returned', result: partial }))
      .toEqual({ status: 'timeout', depth: null, score: null });
    expect(classifySearchOutcome({ kind: 'returned', result: { ...result, rootLegalActionCount: 0 } }).status)
      .toBe('invalid-result');
    expect(classifySearchOutcome({ kind: 'returned', result: { ...result, rootLegalActionCount: 1 } }).status)
      .toBe('invalid-result');
  });

  it('rejects terminal-tag substitution and a broken shallower pass', () => {
    const result = completed(2);
    expect(classifySearchOutcome({ kind: 'returned', result }).status).toBe('completed');
    expect(classifySearchOutcome({ kind: 'returned', result: { ...result, resultSource: 'ended-position' } }).status)
      .toBe('invalid-result');
    const [first, ...later] = result.iterations;
    const iterations = [{ ...first, selectedAction: null, principalVariation: [], selectedEvaluation: Infinity }, ...later];
    expect(classifySearchOutcome({ kind: 'returned', result: { ...result, iterations } }).status)
      .toBe('invalid-result');
  });

  it('keeps execution failure separate from a returned invalid result or terminal observation', () => {
    const result = completed();
    expect(classifySearchOutcome({ kind: 'failed', detail: 'worker exited' }))
      .toEqual({ status: 'execution-error', detail: 'worker exited', depth: null, score: null });
    for (const invalid of [{ ...result, completedDepth: 2 }, { ...result, principalVariation: [] },
      { ...result, selectedEvaluation: Infinity }, { ...result, timedOut: true, iterations: [] }]) {
      expect(classifySearchOutcome({ kind: 'returned', result: invalid }))
        .toEqual({ status: 'invalid-result', depth: null, score: null });
    }
    expect(classifySearchOutcome({ kind: 'returned', result: { ...result, resultSource: 'no-legal-actions',
      rootLegalActionCount: 0, completedDepth: 0, depth: 0, iterations: [], selectedAction: null, principalVariation: [] } }))
      .toEqual({ status: 'terminal', depth: null, score: null });
  });
});

describe('read-only audited journal diagnosis', () => {
  const roots: string[] = [];
  afterEach(() => {
    for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  function syntheticJournal(interrupted = false) {
    const dir = mkdtempSync(join(tmpdir(), 'shogi-blunder-observation-'));
    roots.push(dir);
    const start = fixtureStart();
    if (interrupted) start.conditions.stopAfter = 1;
    const path = join(dir, 'journal.jsonl');
    const writer = new JournalWriter(path, start.conditions.maxBytes, start.conditions.reserveBytes);
    try {
      runJournalGame(start, writer, fixtureSearch, () => 0);
    } finally {
      writer.close();
    }
    return path;
  }

  it('uses the existing audit and replay, preserving the journal and agreeing with aggregation', () => {
    const path = syntheticJournal();
    const original = readFileSync(path);
    const aggregate = aggregateJournals([path, path]);
    expect(aggregate.counts).toMatchObject({ games: 1, complete: 1 });
    expect(reviewJournalMove(path, 2)).toMatchObject({
      status: 'reviewed', ply: 2, hash: aggregate.games[0].hash, search: { status: 'completed', depth: 1 },
    });
    expect(reviewJournalMove(path, 4)).toMatchObject({ status: 'missing-ply' });
    expect(() => reviewJournalMove(path, 0)).toThrow(RangeError);
    expect(readFileSync(path)).toEqual(original);
  });

  it('excludes interrupted and corrupt journals from move diagnoses', () => {
    const interrupted = syntheticJournal(true);
    const corrupt = join(roots.at(-1)!, 'corrupt.jsonl');
    writeFileSync(corrupt, 'invalid journal\n');
    expect(reviewJournalMove(interrupted, 1)).toMatchObject({ status: 'unavailable', auditStatus: 'incomplete', reason: 'interrupted' });
    expect(reviewJournalMove(corrupt, 1)).toMatchObject({ status: 'unavailable', auditStatus: 'corrupt' });
    expect(aggregateJournals([interrupted, corrupt]).counts).toMatchObject({ complete: 0, incomplete: 1, corrupt: 1 });
  });
});
