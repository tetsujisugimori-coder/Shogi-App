import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { closeSync, fsyncSync, mkdirSync, openSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism, arch, cpus, platform, release } from 'node:os';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import {
  analyzeAlphaBetaSearch, analyzeTimeLimitedIterativeDeepeningAlphaBetaSearch,
} from '../src/domain/shogi/twoPlyAlphaBetaAi';
import { resolveSearchEvaluationPreset } from '../src/domain/shogi/searchEvaluationPresets';
import { parse, stringify, valueHash } from './benchmarks/journalIO';
import { buildPlan, comparisonPositions, settings, summarize, type Observation } from './benchmarks/seeComparison';
import { assertPlannedInventory, requireIndependentStart } from './benchmarks/seePhase2Safety';
import type { Result } from './benchmarks/tacticalDiagnostics';

const root = resolve(import.meta.dirname, '..');
const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
const source = { head: git('rev-parse', 'HEAD'), tree: git('rev-parse', 'HEAD^{tree}') };
const positions = comparisonPositions();
const plan = buildPlan(source, positions);
const planHash = valueHash(plan);
const [command, argument, output] = process.argv.slice(2);

type Receipt = { decision: 'PASS'; planHash: string; reviewUrl: string };

function readReceipt(file: string) {
  const receipt = JSON.parse(readFileSync(file, 'utf8')) as Receipt;
  assert.equal(receipt.decision, 'PASS', 'comparison start review has not passed');
  assert.equal(receipt.planHash, planHash, 'review receipt does not match the exact source and plan');
  assert.match(receipt.reviewUrl, /^https:\/\/github\.com\/tetsujisugimori-coder\/Shogi-App\/(issues|pull)\/\d+#(?:issuecomment|pullrequestreview)-\d+$/);
  return receipt;
}

function requireCleanSource() {
  assert.equal(git('status', '--porcelain', '--untracked-files=all'), '', 'run from a clean committed checkout');
}

function save(file: string, value: unknown) {
  const fd = openSync(file, 'wx');
  try {
    writeFileSync(fd, stringify(value));
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

function resultFromWorker(row: Observation): Result | null {
  if (row.status !== 0 || row.signal !== null || row.processError !== null) return null;
  try {
    const reply = parse<{ planHash: string; trial: Observation['trial']; result: Result }>(row.stdout);
    assert.equal(reply.planHash, planHash);
    assert.equal(valueHash(reply.trial), valueHash(row.trial));
    return reply.result ?? null;
  } catch {
    // Nonconforming replies stay invalid. Preserve stdout for inspection.
    return null;
  }
}

if (command === 'plan' && !argument) {
  process.stdout.write(JSON.stringify({ planHash, ...plan }, null, 2) + '\n');
} else if (command === 'worker' && argument && output) {
  requireCleanSource();
  requireIndependentStart();
  readReceipt(argument);
  const trial = plan.trials[Number(output) - 1];
  const position = positions.find(item => item.id === trial?.position.id);
  assert.ok(trial && position);
  assert.equal(valueHash(position.state), trial.position.hash);
  const evaluation = resolveSearchEvaluationPreset(settings.evaluationPreset);
  const result = trial.kind === 'fixed'
    ? analyzeAlphaBetaSearch(position.state, settings.fixedDepth, evaluation, undefined, trial.options)
    : analyzeTimeLimitedIterativeDeepeningAlphaBetaSearch(
      position.state, settings.timedMaxDepth, settings.budgetMs, evaluation, undefined, trial.options,
    );
  assert.equal(valueHash(position.state), trial.position.hash, 'search modified input');
  process.stdout.write(stringify({ planHash, trial, result }));
} else if (command === 'run' && argument && output) {
  requireCleanSource();
  requireIndependentStart();
  const receiptPath = resolve(argument);
  const receipt = readReceipt(receiptPath);
  const directory = resolve(output);
  const fromRoot = relative(root, directory);
  assert.ok(fromRoot === '..' || fromRoot.startsWith('..' + sep) || isAbsolute(fromRoot),
    'output must be outside source checkout');
  mkdirSync(directory);
  save(join(directory, 'manifest.json'), {
    plan, planHash, receipt, positions,
    environment: {
      node: process.version, os: platform(), release: release(), arch: arch(), cpu: cpus()[0]?.model,
      availableParallelism: availableParallelism(), workers: 1, oneProcessPerTrial: true,
    },
  });
  const observations: Observation[] = [];
  for (const trial of plan.trials) {
    requireCleanSource();
    assert.equal(git('rev-parse', 'HEAD'), source.head, 'source changed during run');
    const started = performance.now();
    const child = spawnSync(process.execPath, [
      ...process.execArgv, import.meta.filename, 'worker', receiptPath, String(trial.id),
    ], { cwd: root, encoding: 'utf8', timeout: 30_000, killSignal: 'SIGKILL' });
    const row: Observation = {
      trial, status: child.status, signal: child.signal, processError: child.error?.message ?? null,
      stdout: child.stdout ?? '', stderr: child.stderr ?? '', elapsedMs: performance.now() - started, result: null,
    };
    row.result = resultFromWorker(row);
    save(join(directory, `trial-${trial.id}.json`), row);
    observations.push(row);
  }
  save(join(directory, 'summary.json'), summarize(plan, positions, observations));
} else if (command === 'audit' && argument && !output) {
  requireCleanSource();
  const directory = resolve(argument);
  assertPlannedInventory(readdirSync(directory,{withFileTypes:true}).map(e=>({ name:e.name,regular:e.isFile() })),plan.trials.map(t=>t.id));
  const saved = parse<{ plan: unknown; planHash: string }>(readFileSync(join(directory, 'manifest.json'), 'utf8'));
  assert.equal(saved.planHash, planHash, 'use the original fixed source to reaggregate');
  assert.equal(valueHash(saved.plan), planHash, 'stored plan is inconsistent');
  const observations = plan.trials.flatMap(trial => {
    try {
      const row = parse<Observation>(readFileSync(join(directory, `trial-${trial.id}.json`), 'utf8'));
      assert.equal(row.trial.id, trial.id, 'record does not match its trial filename');
      assert.equal(valueHash(row.result), valueHash(resultFromWorker(row)), 'derived result does not match original stdout');
      return [row];
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    }
  });
  process.stdout.write(JSON.stringify(summarize(plan, positions, observations), null, 2) + '\n');
} else {
  throw new Error('Usage: plan | run <start-review.json> <new-output-directory> | audit <output-directory>');
}
