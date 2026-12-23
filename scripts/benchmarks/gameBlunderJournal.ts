import { cloneBoardState } from '../../src/domain/shogi/replay';
import { applyDiagnosticAction, classify, traceExchange } from './gameBlunderDiagnosis';
import { classifySearchOutcome } from './gameBlunderSearchOutcome';
import { auditJournal, validateJournalSearch } from './matchJournal';

/** Read a single audited move and its bounded recorded continuation. */
export function reviewJournalMove(path: string, ply: number) {
  if (!Number.isSafeInteger(ply) || ply < 1) throw new RangeError('Expected a positive journal ply.');
  const audit = auditJournal(path);
  if (audit.status !== 'complete' || !audit.start) {
    return { status: 'unavailable' as const, auditStatus: audit.status, hash: audit.hash,
      reason: audit.error ?? audit.end?.reason ?? 'no-complete-journal' };
  }

  const move = audit.moves[ply - 1];
  if (!move) return { status: 'missing-ply' as const, hash: audit.hash, ply };

  let state = cloneBoardState(audit.start.initialState);
  for (const earlier of audit.moves.slice(0, ply - 1)) {
    state = applyDiagnosticAction(state, earlier.action);
  }
  const continuation = audit.moves.slice(ply, ply + 7).map(row => row.action);
  const trace = traceExchange(state, move.action, continuation);
  const observation = move.search;
  // The journal audit validates the concrete timed result. Assert the same contract
  // for this move to narrow the generic self-play type before diagnosis.
  validateJournalSearch(state, observation, audit.start);
  const search = classifySearchOutcome({ kind: 'returned', result: observation });
  const labels = classify(state, trace, move.search.selectedEvaluation, null, move.action);
  return { status: 'reviewed' as const, hash: audit.hash, ply, trace, search, ...labels };
}
