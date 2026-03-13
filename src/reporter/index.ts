/**
 * Reporter: formats and emits run results to stdout/stderr.
 */

import chalk from 'chalk';
import type { StepResult, RunResult } from '../runner/runScenario';

export type ReportFormat = 'pretty' | 'json';

export function reportResult(result: RunResult, format: ReportFormat): void {
  if (format === 'json') {
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
    return;
  }

  // Pretty format
  const scenarioLabel = result.pass
    ? chalk.green('✓ PASS')
    : chalk.red('✗ FAIL');

  console.log(`\n${scenarioLabel}  ${chalk.bold(result.scenario)}`);
  console.log(`  Duration: ${result.durationMs}ms`);

  for (const step of result.steps) {
    reportStep(step);
  }

  if (!result.pass) {
    process.exitCode = 1;
  }
}

function reportStep(step: StepResult): void {
  const label = step.pass
    ? chalk.green('  ✓')
    : step.skipped
    ? chalk.yellow('  -')
    : chalk.red('  ✗');

  const suffix = step.skipped
    ? chalk.dim(' (skipped)')
    : step.retries && step.retries > 0
    ? chalk.yellow(` (${step.retries} retr${step.retries === 1 ? 'y' : 'ies'})`)
    : '';

  console.log(`${label} ${step.name}${suffix}  [${step.durationMs}ms]`);

  if (!step.pass && step.error) {
    console.error(chalk.red(`    Error: ${step.error}`));
  }

  if (step.matchResults) {
    for (const mr of step.matchResults) {
      if (!mr.pass) {
        console.error(chalk.red(`    Expectation: ${mr.message}`));
      }
    }
  }
}
